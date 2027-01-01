"""What the owner needs to know about the picture store, in plain words.

Reads the same records as the operator report. It never clears anything: an
upload that stopped halfway keeps its space until someone settles it by hand.
"""
from datetime import datetime
from typing import Annotated, Literal, Optional
from uuid import UUID

from pydantic import Field
from sqlalchemy import and_, func, or_, select

from ..contracts import StrictModel
from ..models import SocialMediaAsset
from ..service import utc
from .models import SocialMediaBudget, SocialMediaUpload

Count = Annotated[int, Field(strict=True, ge=0)]
MOST_UNFINISHED = 50
REASONS = {
    'saving': 'It is still being saved.',
    'stopped': 'The upload stopped before it finished.',
    'refused': 'The file couldn\'t be read as a picture, so it wasn\'t saved.',
    'unconfirmed': 'The store didn\'t confirm that it was saved.',
}
CANT_SEND = {
    'store_off': 'Pictures can\'t be sent yet. The picture store is off.',
    'checker_missing': 'Pictures can\'t be sent yet. The server can\'t check them.',
}


class Unfinished(StrictModel):
    asset_id: UUID
    filename: str
    started_at: datetime
    held_bytes: Count
    reason: Literal['saving', 'stopped', 'refused', 'unconfirmed']
    text: str


class PictureSpace(StrictModel):
    can_send: bool
    reason: Optional[Literal['store_off', 'checker_missing']]
    text: Optional[str]
    saved: Count
    used_bytes: Count
    limit_bytes: Count
    your_used_bytes: Count
    your_limit_bytes: Count
    # False when the running total and the uploads themselves don't agree. The larger one is shown.
    count_agrees: bool
    unfinished: Annotated[tuple[Unfinished, ...], Field(max_length=MOST_UNFINISHED)]
    unfinished_total: Count
    unfinished_bytes: Count


def sending(service):
    """Why a picture can't be saved or sent, or None when nothing here stands in its way.

    The sender reads the store through the same switch, so the two go together
    (worker/startup.py, native_runtime).
    """
    if not service.config.enabled or service.runtime.storage is None:
        return 'store_off'
    return None if {'image/jpeg', 'image/png'} <= set(service.runtime.available_mimes()) else 'checker_missing'


def _reason(asset, upload, now):
    if asset.lease_expires_at and utc(asset.lease_expires_at) > now:
        return 'saving'
    if upload.finalization_epoch is not None and not upload.finalization_settled:
        return 'unconfirmed'
    if asset.state == 'failed':
        return 'refused' if asset.inspection_error else 'stopped'
    return 'saving' if asset.state == 'pending' and utc(upload.grant_renewal_deadline) > now else 'stopped'


def picture_space(service, actor):
    db = service.db
    why = sending(service)
    with db.begin():
        now = service.now()
        def held(*where):
            return int(db.scalar(select(func.coalesce(func.sum(SocialMediaUpload.reserved_bytes), 0)).where(*where)))
        def counted(scope):
            return db.scalar(select(SocialMediaBudget.bytes_used).where(SocialMediaBudget.scope == scope))
        everyone, mine = held(), held(SocialMediaUpload.actor_id == actor)
        running, my_running = counted('global'), counted('actor:' + str(actor))
        # Nothing ever uploaded leaves no running total, and that agrees with zero.
        agrees = (running if running is not None else 0) == everyone and (my_running if my_running is not None else 0) == mine
        unsettled = and_(SocialMediaUpload.finalization_epoch.is_not(None), SocialMediaUpload.finalization_settled == 0)
        left = and_(SocialMediaUpload.reserved_bytes > 0, or_(SocialMediaAsset.state.not_in(('ready', 'archived')), unsettled))
        joined = select(SocialMediaAsset, SocialMediaUpload).join(SocialMediaUpload, SocialMediaUpload.asset_id == SocialMediaAsset.id).where(left)
        total, left_bytes = db.execute(select(func.count(), func.coalesce(func.sum(SocialMediaUpload.reserved_bytes), 0)).select_from(
            SocialMediaUpload).join(SocialMediaAsset, SocialMediaUpload.asset_id == SocialMediaAsset.id).where(left)).one()
        unfinished = []
        for asset, upload in db.execute(joined.order_by(SocialMediaAsset.created_at.desc(), SocialMediaAsset.id).limit(MOST_UNFINISHED)):
            reason = _reason(asset, upload, now)
            unfinished.append(Unfinished(asset_id=asset.id, filename=asset.original_filename, started_at=utc(asset.created_at),
                held_bytes=upload.reserved_bytes, reason=reason, text=REASONS[reason]))
        saved = db.scalar(select(func.count()).select_from(SocialMediaAsset).where(SocialMediaAsset.state == 'ready', SocialMediaAsset.deleted_at.is_(None)))
    return PictureSpace(can_send=why is None, reason=why, text=CANT_SEND.get(why), saved=saved,
        used_bytes=max(everyone, running or 0), limit_bytes=service.config.total_quota_bytes,
        your_used_bytes=max(mine, my_running or 0), your_limit_bytes=service.config.actor_quota_bytes, count_agrees=agrees,
        unfinished=tuple(unfinished), unfinished_total=total, unfinished_bytes=int(left_bytes))
