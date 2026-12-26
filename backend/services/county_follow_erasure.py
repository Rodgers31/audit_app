"""Coordinate an Auth deletion with erasure in the separately owned data DB."""

from uuid import UUID

from sqlalchemy import delete, func, select

from county_follow_models import CountyFollowEmailPreference, CountyFollowErasureHold
from services.county_follow_privacy import holds_ready, lock_account, table_ready
from supabase_admin import SupabaseAdminError, _verify_account_record


class CountyErasureDeferred(RuntimeError):
    """Erasure is incomplete. A durable hold, if created, protects delivery."""


def _auth_absent(account_id, lookup):
    identity = str(account_id)
    try:
        record = lookup(identity)
    except SupabaseAdminError as error:
        if error.user_not_found:
            return True
        raise
    _verify_account_record(record, "id", identity)
    return False


def _held(db, account_id):
    return db.get(CountyFollowErasureHold, account_id, populate_existing=True)


def _erase_local(db, account_id):
    # The private delivery foreign key cascades from the preference. Publication
    # evidence has no owner identity and may serve other recipients.
    db.execute(delete(CountyFollowEmailPreference).where(CountyFollowEmailPreference.account_id == account_id))
    db.execute(delete(CountyFollowErasureHold).where(CountyFollowErasureHold.account_id == account_id))
    db.commit()


def coordinate_account_erasure(db, account_id: UUID, *, lookup_auth, delete_auth):
    """Confirm Auth deletion and finish county erasure before acknowledging it.

    The caller supplies its existing verified deletion callback. Each phase
    owns the clean request session. If cleanup fails after Auth accepts, the
    earlier hold remains committed and an operator can verify and resume it.
    """
    if not table_ready(db, CountyFollowEmailPreference.__tablename__):
        delete_auth()
        return
    lock_account(db, account_id)
    has_data = db.scalar(select(CountyFollowEmailPreference.id).where(
        CountyFollowEmailPreference.account_id == account_id,
    ).limit(1)) is not None
    schema = holds_ready(db)
    hold = _held(db, account_id) if schema else None
    if not has_data and hold is None:
        # A first opt-in waits for this provider action to finish. After it
        # acquires the same lock, it must reverify the account with Auth.
        delete_auth()
        db.commit()
        return
    if not schema:
        raise CountyErasureDeferred("County erasure storage is unavailable")
    if hold is None:
        db.add(CountyFollowErasureHold(
            account_id=account_id, requested_at=db.scalar(select(func.clock_timestamp())),
        ))
    db.commit()

    lock_account(db, account_id)
    if _held(db, account_id) is None:
        # A concurrent acknowledged request may have finished both stores.
        try:
            if _auth_absent(account_id, lookup_auth):
                db.commit()
                return
        except SupabaseAdminError:
            pass
        raise CountyErasureDeferred("County erasure requires a new confirmation")
    try:
        absent = _auth_absent(account_id, lookup_auth)
        if not absent:
            delete_auth()
    except Exception as error:
        # An unknown response might follow provider commit. Only an exact GET
        # can prove absence. A known refusal plus verified presence unwinds the
        # hold and preserves the prior preference and queued delivery.
        try:
            absent = _auth_absent(account_id, lookup_auth)
        except SupabaseAdminError:
            raise CountyErasureDeferred("Auth deletion could not be verified") from None
        if not absent:
            if isinstance(error, SupabaseAdminError) and error.status_code in (400, 401, 403, 409, 422, 429):
                db.execute(delete(CountyFollowErasureHold).where(CountyFollowErasureHold.account_id == account_id))
                db.commit()
                raise
            raise CountyErasureDeferred("Auth deletion could not be verified") from None
    _erase_local(db, account_id)


def resume_confirmed_erasure(db, account_id: UUID, *, lookup_auth):
    """Complete local cleanup only for the exact held UUID now absent in Auth."""
    if not holds_ready(db):
        return "unavailable"
    lock_account(db, account_id)
    if _held(db, account_id) is None:
        return "no_hold"
    try:
        if not _auth_absent(account_id, lookup_auth):
            return "auth_account_present"
    except SupabaseAdminError:
        return "auth_lookup_unavailable"
    _erase_local(db, account_id)
    return "erased"
