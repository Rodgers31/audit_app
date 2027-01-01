"""One picture, from saving it to a short-lived address, and what a failed one leaves behind."""
import asyncio
from datetime import datetime, timedelta, timezone
from io import BytesIO
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from PIL import Image

from admin_gate import refusals
from social.adapters.meta_validation import InstagramFacebookLoginValidation
from social.contracts import InspectedAsset, ResolvedPostPayload, canonical_hash
from social.media.api import router
from social.media.config import MediaConfig
from social.media.models import SocialMediaBudget, SocialMediaUpload
from social.media.runtime import MediaRuntime
from social.media.service import MediaService
from social.media.space import picture_space
from social.models import SocialMediaAsset
from social.service import SocialError
from social.worker.materials import VerifiedMediaAccess
from test_media_api import BASE, client
from test_media_support import ACTOR, ENDPOINT, intent, media, media_db, upload_ready


def jpeg():
    output = BytesIO(); Image.new('RGB', (1080, 1080), '#fffefa').save(output, format='JPEG', quality=92); return output.getvalue()


def save(media, data, **updates):
    svc, storage = media
    grant = svc.initiate(ACTOR, uuid4(), {'filename': 'auditgava-nairobi.jpg', 'declared_mime_type': 'image/jpeg', 'declared_size': len(data), **updates}, uuid4())
    storage.objects[storage.last_key] = (data, 'image/jpeg', None)
    return grant.asset.id


def test_a_figures_picture_is_saved_and_handed_over_for_five_minutes(media):
    svc, storage = media; data = jpeg()
    asset_id = save(media, data, alt_text='Nairobi County owes KES 86.9 billion in unpaid bills. Controller of Budget, p. 52.')
    ready = svc.complete(ACTOR, asset_id, uuid4(), 1, uuid4())
    asset = InspectedAsset(asset_id=ready.id, sha256=ready.sha256, mime_type=ready.mime_type, byte_size=ready.byte_size, width=ready.width, height=ready.height,
        alt_text=ready.default_alt_text, duration_ms=None, frame_rate_milli_fps=None)
    payload = dict(account_id=uuid4(), platform='instagram', api_product='instagram_graph_facebook_login', external_account_id='1', format='image',
        text='Nairobi County owes its suppliers.', assets=(asset,), evidence_hash='b' * 64, content_hash='c' * 64)
    post = ResolvedPostPayload(**payload)
    assert InstagramFacebookLoginValidation(None)._content_errors(post) == []
    door = VerifiedMediaAccess(svc.db.bind, storage, allowed_origin=urlsplit(ENDPOINT).hostname).for_payload(post)
    fetch = asyncio.run(door.provider_fetch_url(asset, 120))
    left = fetch.expires_at - datetime.now(timezone.utc)
    assert timedelta(minutes=4) < left <= timedelta(minutes=5)
    assert fetch.sha256 == ready.sha256 and fetch.url not in repr(fetch)
    space = picture_space(svc, ACTOR)
    assert (space.can_send, space.saved, space.unfinished_total, space.count_agrees) == (True, 1, 0, True)
    # The store holds two copies, the one that came in and the checked one, and both are counted.
    assert space.used_bytes == space.your_used_bytes == 2 * len(data)


def test_a_failed_upload_is_shown_and_its_space_stays_counted(media):
    svc, _ = media; broken = b'not a picture' * 40
    asset_id = save(media, broken)
    with pytest.raises(SocialError, match='MEDIA_INSPECTION_FAILED'):
        svc.complete(ACTOR, asset_id, uuid4(), 1, uuid4())
    upload_ready(media)
    space = picture_space(svc, ACTOR)
    assert space.unfinished_total == 1 and space.unfinished_bytes == 2 * len(broken)
    left = space.unfinished[0]
    assert (left.asset_id, left.reason, left.held_bytes) == (asset_id, 'refused', 2 * len(broken))
    everything = sum(row.reserved_bytes for row in svc.db.query(SocialMediaUpload))
    svc.db.rollback()
    assert space.used_bytes == everything > space.unfinished_bytes and space.count_agrees


def test_one_that_never_arrived_says_so_once_its_time_is_over(media):
    svc, storage = media
    grant = svc.initiate(ACTOR, uuid4(), intent(), uuid4())
    assert picture_space(svc, ACTOR).unfinished[0].reason == 'saving'
    upload = svc.db.get(SocialMediaUpload, grant.asset.id)
    upload.grant_renewal_deadline = datetime.now(timezone.utc) - timedelta(seconds=1); svc.db.commit()
    left = picture_space(svc, ACTOR).unfinished[0]
    assert (left.reason, left.held_bytes) == ('stopped', upload.reserved_bytes)


def test_it_shows_the_larger_count_when_the_two_disagree(media):
    svc, _ = media; upload_ready(media)
    true = picture_space(svc, ACTOR).used_bytes
    svc.db.query(SocialMediaBudget).filter_by(scope='global').update({'bytes_used': 1}); svc.db.commit()
    space = picture_space(svc, ACTOR)
    assert space.used_bytes == true and not space.count_agrees
    svc.db.query(SocialMediaBudget).filter_by(scope='global').update({'bytes_used': true + 9}); svc.db.commit()
    assert picture_space(svc, ACTOR).used_bytes == true + 9


def test_it_never_says_a_picture_can_go_out_when_something_is_off(media, media_db, monkeypatch):
    svc, _ = media
    with monkeypatch.context() as missing:
        missing.setattr(MediaRuntime, 'available_mimes', lambda self: ('image/png',))
        assert picture_space(svc, ACTOR).reason == 'checker_missing'
    off = MediaService(media_db, MediaRuntime(MediaConfig(), None, None))
    space = picture_space(off, ACTOR)
    assert (space.can_send, space.reason) == (False, 'store_off')
    assert space.text.startswith('Pictures can\'t be sent yet.')
    assert space.used_bytes == 0 and space.count_agrees


def test_only_an_admin_reads_it(media):
    found, touched = refusals(router, 'GET', BASE + '/space')
    assert found == [(401, 'AUTHENTICATION_REQUIRED'), (401, 'AUTHENTICATION_REQUIRED'), (403, 'PERMISSION_DENIED')]
    assert not touched
    answer = client(media).get(BASE + '/space')
    assert answer.status_code == 200 and answer.json()['limit_bytes'] == 2 * 1024 ** 3
    assert 'storage_key' not in answer.text and 'r2.cloudflarestorage' not in answer.text
