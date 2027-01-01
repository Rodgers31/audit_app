"""Admin users: auth identities joined to profiles, with verified mutations."""
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from typing import List, Literal, Optional
from math import isfinite
from uuid import UUID, uuid4

import httpx
from database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field
from fastapi.routing import APIRoute
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from sqlalchemy import delete, func, inspect, select
from sqlalchemy.orm import Session

import admin_users_provider as supabase_admin
from admin_users_provider import record_admin_action
from supabase_auth import AdminUser, require_admin
from models import NewsletterSubscriber
from services import corrections, data_requests
from services.account_export import AccountExport, export_account
from services.admin_audit_storage import get_audit_db
from services.county_follow_erasure import CountyErasureDeferred, coordinate_account_erasure, resume_confirmed_erasure
from services.data_requests import CHANGING, DataRequest, read_requests
from services.newsletter_receipt_store import requests as newsletter_receipts
from utils.hidden_address import hidden_address


class UsersRoute(APIRoute):
    """Keep private user responses uncacheable, including rejected requests."""
    def get_route_handler(self):
        original = super().get_route_handler()
        async def handle(request):
            try:
                response = await original(request)
            except StarletteHTTPException as error:
                if error.status_code >= 500 and error.status_code not in {502, 503}:
                    error = HTTPException(503, 'User service is unavailable.', headers=error.headers)
                elif error.status_code >= 500:
                    error = HTTPException(error.status_code, 'User service is unavailable.', headers=error.headers)
                elif error.status_code in {401, 403}:
                    error.detail = 'Administrator access required.'
                response = await http_exception_handler(request, error)
            except RequestValidationError:
                response = JSONResponse(status_code=422, content={'detail': 'Invalid user request.'})
            except Exception:
                response = JSONResponse(status_code=503, content={'detail': 'User service is unavailable.'})
            response.headers['Cache-Control'] = 'no-store'
            response.headers['Vary'] = 'Authorization'
            return response
        return handle


router = APIRouter(prefix='/api/v1/admin/users', tags=['Admin'],
                   dependencies=[Depends(require_admin)], route_class=UsersRoute)


class AdminUserSummary(BaseModel):
    id: str
    email: Optional[str]
    display_name: Optional[str]
    roles: List[str]
    created_at: Optional[datetime]
    last_sign_in_at: Optional[datetime]
    email_confirmed: bool
    banned_until: Optional[datetime]


class AdminUserList(BaseModel):
    users: List[AdminUserSummary]
    total: int
    page: int
    page_size: int
    has_more: bool


class AdminUserDetail(AdminUserSummary):
    app_metadata: dict
    user_metadata: dict
    updated_at: Optional[datetime]


class AdminUserMutation(AdminUserDetail):
    ok: bool
    audit_recorded: bool


class AdminUserStats(BaseModel):
    total_users: int
    admin_users: int
    new_last_7_days: int
    new_last_30_days: int


class UpdateRolesBody(BaseModel):
    roles: List[str] = Field(max_length=32)


class SendResetBody(BaseModel):
    redirect_to: Optional[str] = Field(default=None, max_length=2048)


# The Auth API has no email-substring contract shared by all supported versions.
# Scan before filtering/pagination; never label a partial scan as an exact total.
_PROVIDER_PAGE_SIZE = 100
_MAX_PROVIDER_PAGES = 100
_KNOWN_ROLES = {'citizen', 'admin'}
# Two admins who take each other's role away at the same moment would leave
# nobody. One server process answers the site, so the second one waits here and
# is then told what the first one did.
_ADMIN_CHANGES = Lock()


def _bad_provider():
    raise HTTPException(502, 'User provider returned an invalid response.')


def _provider(call, *args, **kwargs):
    try:
        return call(*args, **kwargs)
    except supabase_admin.SupabaseAdminError as error:
        if error.status_code == 404:
            raise HTTPException(404, 'User or profile not found.') from None
        if error.status_code == 429:
            raise HTTPException(429, 'User provider rate limit reached. Try later.') from None
        if error.status_code == 503:
            raise HTTPException(503, 'User provider is unavailable. Try later.') from None
        raise HTTPException(502, 'User provider rejected the request.') from None
    except httpx.HTTPError:
        raise HTTPException(503, 'User provider is unavailable. Try later.') from None


def _id(value):
    if not isinstance(value, str):
        _bad_provider()
    try:
        return str(UUID(value))
    except ValueError:
        _bad_provider()


def _parse_iso(value) -> Optional[datetime]:
    if value is None:
        return None
    if not isinstance(value, (str, datetime)):
        _bad_provider()
    try:
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(value.replace('Z', '+00:00'))
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed
    except ValueError:
        _bad_provider()


def _auth_user(value, expected_id=None):
    if not isinstance(value, dict):
        _bad_provider()
    _reject_failure(value)
    user = dict(value)
    user['id'] = _id(user.get('id'))
    if expected_id is not None and user['id'] != expected_id:
        _bad_provider()
    for field in ('email',):
        if user.get(field) is not None and not isinstance(user[field], str):
            _bad_provider()
    for field in ('created_at', 'updated_at', 'last_sign_in_at', 'banned_until', 'email_confirmed_at'):
        _parse_iso(user.get(field))
    for field in ('app_metadata', 'user_metadata'):
        if user.get(field) is not None and not isinstance(user[field], dict):
            _bad_provider()
        _safe_metadata(user.get(field) or {})
    return user


def _profile(value, expected_id):
    if not isinstance(value, dict) or _id(value.get('id')) != expected_id:
        _bad_provider()
    _reject_failure(value)
    roles = value.get('roles')
    if not isinstance(roles, list) or any(not isinstance(role, str) or not role.strip() for role in roles):
        _bad_provider()
    if value.get('display_name') is not None and not isinstance(value['display_name'], str):
        _bad_provider()
    return {**value, 'id': expected_id, 'roles': list(dict.fromkeys(roles))}


def _profile_map(user_ids):
    result = {}
    # Bound URL length and ensure provider row limits cannot silently drop roles.
    for offset in range(0, len(user_ids), _PROVIDER_PAGE_SIZE):
        batch = user_ids[offset:offset + _PROVIDER_PAGE_SIZE]
        rows = _provider(supabase_admin.get_profiles, batch)
        if not isinstance(rows, list):
            _bad_provider()
        for row in rows:
            if not isinstance(row, dict):
                _bad_provider()
            uid = _id(row.get('id'))
            if uid not in batch or uid in result:
                _bad_provider()
            result[uid] = _profile(row, uid)
    return result


def _all_users():
    users, seen = [], set()
    for page in range(1, _MAX_PROVIDER_PAGES + 1):
        response = _provider(supabase_admin.list_users, page=page, per_page=_PROVIDER_PAGE_SIZE)
        if not isinstance(response, dict) or not isinstance(response.get('users'), list):
            _bad_provider()
        _reject_failure(response)
        rows = response['users']
        if len(rows) > _PROVIDER_PAGE_SIZE:
            _bad_provider()
        for row in rows:
            user = _auth_user(row)
            if user['id'] in seen:
                raise HTTPException(503, 'User list changed while loading. Refresh to try again.')
            seen.add(user['id'])
            users.append(user)
        if len(rows) < _PROVIDER_PAGE_SIZE:
            return users
    raise HTTPException(503, 'User list exceeds the verified scan limit. Narrower provider query support is required.')


def _to_summary(auth_user, profile):
    return AdminUserSummary(id=auth_user['id'], email=auth_user.get('email'),
        display_name=(profile or {}).get('display_name'), roles=(profile or {}).get('roles', []),
        created_at=_parse_iso(auth_user.get('created_at')),
        last_sign_in_at=_parse_iso(auth_user.get('last_sign_in_at')),
        email_confirmed=auth_user.get('email_confirmed_at') is not None,
        banned_until=_parse_iso(auth_user.get('banned_until')))


_SENSITIVE_METADATA_KEYS = ('token', 'secret', 'password', 'credential', 'apikey',
                            'authorization', 'actionlink', 'emailotp', 'privatekey')


def _safe_metadata(value, depth=0):
    """Validate JSON metadata and strip credential fields at every depth."""
    if depth > 25:
        _bad_provider()
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            if not isinstance(key, str):
                _bad_provider()
            normalized = ''.join(character for character in key.lower() if character.isalnum())
            if not any(marker in normalized for marker in _SENSITIVE_METADATA_KEYS):
                result[key] = _safe_metadata(item, depth + 1)
        return result
    if isinstance(value, list):
        return [_safe_metadata(item, depth + 1) for item in value]
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, (int, float)):
        try:
            if isfinite(value):
                return value
        except OverflowError:
            pass
    _bad_provider()


def _detail(auth_user, profile):
    return AdminUserDetail(**_to_summary(auth_user, profile).model_dump(),
        app_metadata=_safe_metadata(auth_user.get('app_metadata') or {}),
        user_metadata=_safe_metadata(auth_user.get('user_metadata') or {}),
        updated_at=_parse_iso(auth_user.get('updated_at')))


def _reject_failure(value):
    # HTTP 200 alone cannot override explicit rejection or malformed verdicts.
    if any(key in value for key in ('error', 'errors', 'error_code')):
        _bad_provider()
    if any(key in value and value[key] is not True for key in ('ok', 'success')):
        _bad_provider()


def _ack(value, expected_id=None):
    if not isinstance(value, dict):
        _bad_provider()
    _reject_failure(value)
    allowed = {'ok', 'success'} | ({'id'} if expected_id is not None else set())
    if set(value) - allowed:
        _bad_provider()
    if 'id' in value and _id(value['id']) != expected_id:
        _bad_provider()


def _delete_ack(value, expected_id):
    """Accept empty deletes and matching raw/wrapped Auth User responses."""
    if isinstance(value, dict):
        _reject_failure(value)
        if 'user' in value:
            if set(value) != {'user'}:
                _bad_provider()
            _auth_user(value['user'], expected_id)
            return
        if 'id' in value:
            _auth_user(value, expected_id)
            return
    _ack(value, expected_id)


@router.get('', response_model=AdminUserList, summary='List users')
def list_users(q: Optional[str] = Query(None, max_length=320),
                     page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    users = _all_users()
    needle = (q or '').strip().casefold()
    if needle:
        users = [user for user in users if needle in (user.get('email') or '').casefold()]
    total = len(users)
    start = (page - 1) * page_size
    selected = users[start:start + page_size]
    profiles = _profile_map([user['id'] for user in selected])
    return AdminUserList(users=[_to_summary(user, profiles.get(user['id'])) for user in selected],
                         total=total, page=page, page_size=page_size, has_more=start + page_size < total)


@router.get('/stats', response_model=AdminUserStats, summary='User stats summary')
def user_stats():
    users = _all_users()
    profiles = _profile_map([user['id'] for user in users])
    now = datetime.now(timezone.utc)
    created = [_parse_iso(user.get('created_at')) for user in users]
    return AdminUserStats(total_users=len(users),
        admin_users=sum('admin' in profiles.get(user['id'], {}).get('roles', []) for user in users),
        new_last_7_days=sum(date is not None and now - timedelta(days=7) <= date <= now for date in created),
        new_last_30_days=sum(date is not None and now - timedelta(days=30) <= date <= now for date in created))


def _is_admin(uid: str) -> bool:
    profile = _provider(supabase_admin.get_profile, uid)
    return profile is not None and 'admin' in _profile(profile, uid)['roles']


def _still_admin(actor: AdminUser) -> None:
    """Call it while holding ``_ADMIN_CHANGES``, before another admin stops being one.

    Nobody can take their own role away or delete themselves, so as long as the
    person asking is still an admin, one is always left.
    """
    if not _is_admin(str(UUID(actor.id))):
        raise HTTPException(403, 'Administrator access required.')


# ── Requests to see or delete a person's data ───────────────────────
# The steps themselves are in services/data_requests.py. These come before
# /{user_id}, which would otherwise read "requests" as an account's number.

Covers = Literal['account', 'sign_up', 'messages']


class NewDataRequest(BaseModel):
    email: EmailStr
    kind: Literal['see', 'delete']
    covers: List[Covers] = Field(min_length=1, max_length=3)
    asked_on: date


class CloseDataRequest(BaseModel):
    how: Literal['answered', 'dropped']


class DataRequestRow(BaseModel):
    id: UUID
    kind: Literal['see', 'delete']
    covers: List[Covers]
    state: Literal['needs_second', 'unfinished', 'to_answer', 'done', 'answered', 'dropped']
    asked_on: Optional[date]
    added_at: datetime
    added_by_you: bool
    finished_at: Optional[datetime]
    # None once the person's details are gone, or for a request that is finished
    hidden_address: Optional[str]


class DataRequestDetail(DataRequestRow):
    address: Optional[str]


class DataRequestList(BaseModel):
    requests: List[DataRequestRow]
    messages: bool  # Can we hold messages from readers yet?


class HeldSignUp(BaseModel):
    signed_up_at: Optional[datetime]
    confirmed: bool
    left_at: Optional[datetime]


class HeldMessage(BaseModel):
    """What they sent through "Report a mistake", and what we answered."""
    sent_at: Optional[datetime]
    page: str
    message: str
    link: Optional[str]
    office: Optional[str]
    our_answer: Optional[str]


class HeldData(BaseModel):
    """What we hold about the person who asked, to send to them."""
    address: Optional[str]
    account: Optional[AccountExport]
    newsletter_sign_ups: List[HeldSignUp]
    messages: List[HeldMessage]


def _address(db: Session, request: DataRequest) -> Optional[str]:
    """The person's address, read from what we still hold about them."""
    if request.sign_up_ids:
        email = db.scalar(select(NewsletterSubscriber.email).where(NewsletterSubscriber.id.in_(request.sign_up_ids)).limit(1))
        if email:
            return email
    for row in corrections.messages_held(db, request.message_ids):
        if row.email:
            return row.email
    if request.account_id:
        try:
            return _auth_user(_provider(supabase_admin.get_user, request.account_id), request.account_id).get('email')
        except HTTPException as error:
            if error.status_code != 404:
                raise
    return None


def _row(request: DataRequest, actor: AdminUser, address: Optional[str]) -> dict:
    return dict(id=request.id, kind=request.kind, covers=request.covers, state=request.state, asked_on=request.asked_on,
                added_at=_parse_iso(request.added_at), added_by_you=request.added_by == actor.id,
                finished_at=_parse_iso(request.finished_at), hidden_address=hidden_address(address), address=address)


def _request(audit: Session, request_id: UUID) -> DataRequest:
    found = next((one for one in read_requests(audit) if one.id == str(request_id)), None)
    if found is None:
        raise HTTPException(404, 'This request was not found.')
    return found


def _in_state(request: DataRequest, *states: str) -> None:
    if request.state not in states:
        raise HTTPException(409, 'This request changed. Look at it again.')


def _write_step(db: Session, actor: AdminUser, action: str, request_id, payload=None) -> None:
    # The entry is the request itself, so a step that isn't written didn't happen.
    if record_admin_action(db, actor=actor, action=action, target_type=data_requests.TARGET,
                           target_id=str(request_id), payload=payload) is not True:
        raise HTTPException(503)


def _delete_what_it_covers(db: Session, actor: AdminUser, request: DataRequest) -> None:
    """Safe to run again: whatever is already gone is skipped. The account goes last, while we still know the address."""
    address = _address(db, request) if 'sign_up' in request.covers else None
    if 'messages' in request.covers:
        corrections.delete_messages(db, request.message_ids, datetime.now(timezone.utc))
        db.commit()
    if 'sign_up' in request.covers:
        db.execute(delete(NewsletterSubscriber).where(NewsletterSubscriber.id.in_(request.sign_up_ids)))
        bind = db.get_bind()
        # Production doesn't have this table yet.
        if address and bind.dialect.name == 'postgresql' and inspect(db.connection()).has_table(
                newsletter_receipts.name, schema=newsletter_receipts.schema):
            db.execute(delete(newsletter_receipts).where(newsletter_receipts.c.email == address.lower()))
        db.commit()
    if 'account' in request.covers:
        try:
            _erase_account(db, UUID(request.account_id), actor)
        except HTTPException as error:
            if error.status_code != 404:
                raise
    _write_step(db, actor, data_requests.DONE, request.id, {'removed': request.covers})


@router.get('/requests', response_model=DataRequestList, summary="Requests to see or delete a person's data")
def list_data_requests(actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                       audit: Session = Depends(get_audit_db)):
    return {'requests': [_row(one, actor, None if one.outcome else _address(db, one)) for one in read_requests(audit)],
            'messages': corrections.tables_ready(db)}


@router.post('/requests', response_model=DataRequestDetail, status_code=201, summary='Add a request that came by email')
def add_data_request(body: NewDataRequest, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                     audit: Session = Depends(get_audit_db)):
    email = body.email.casefold()
    if body.asked_on > datetime.now(timezone.utc).date() + timedelta(days=1):
        raise HTTPException(422, 'The date is in the future.')
    account = next((user for user in _all_users() if (user.get('email') or '').casefold() == email),
                   None) if 'account' in body.covers else None
    sign_ups = list(db.scalars(select(NewsletterSubscriber.id).where(
        func.lower(NewsletterSubscriber.email) == email).order_by(NewsletterSubscriber.id).limit(20))) if 'sign_up' in body.covers else []
    messages = corrections.messages_from(db, email) if 'messages' in body.covers else []
    covers = [part for part, held in (('account', account), ('sign_up', sign_ups), ('messages', messages)) if held]
    if not covers:
        raise HTTPException(404, 'We hold nothing under that address.')
    account_id = account['id'] if account else None
    if account_id == str(UUID(actor.id)) and body.kind == 'delete':
        raise HTTPException(409, 'This is your own account. Another admin has to add the request.')
    request_id = str(uuid4())
    with CHANGING:
        for one in read_requests(audit):
            if not one.outcome and one.kind == body.kind and (
                    (account_id and one.account_id == account_id) or set(sign_ups) & set(one.sign_up_ids)
                    or set(messages) & set(one.message_ids)):
                raise HTTPException(409, 'This person already has a request like this one.')
        payload = {'kind': body.kind, 'covers': covers, 'asked_on': body.asked_on.isoformat(), 'sign_up_ids': sign_ups, 'message_ids': messages}
        _write_step(db, actor, data_requests.ADDED, request_id, {**payload, 'account_id': account_id} if account_id else payload)
    added = DataRequest(id=request_id, kind=body.kind, covers=covers, asked_on=body.asked_on.isoformat(), account_id=account_id,
                        sign_up_ids=sign_ups, message_ids=messages, added_at=datetime.now(timezone.utc), added_by=actor.id)
    return _row(added, actor, body.email)


@router.get('/requests/{request_id}', response_model=DataRequestDetail, summary='One request, with the address in full')
def get_data_request(request_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                     audit: Session = Depends(get_audit_db)):
    request = _request(audit, request_id)
    return _row(request, actor, None if request.outcome else _address(db, request))


@router.post('/requests/{request_id}/agree', summary='Agree to a deletion as the second admin, and do it')
def agree_to_data_request(request_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                          audit: Session = Depends(get_audit_db)):
    with CHANGING:
        request = _request(audit, request_id)
        _in_state(request, 'needs_second')
        if request.added_by == actor.id:
            raise HTTPException(409, 'You added this request, so another admin has to agree.')
        if request.account_id == str(UUID(actor.id)):
            raise HTTPException(400, 'You cannot delete yourself.')
        _write_step(db, actor, data_requests.AGREED, request_id)
        _delete_what_it_covers(db, actor, request)
    return {'ok': True}


@router.post('/requests/{request_id}/finish', summary='Finish a deletion that two admins agreed to and that stopped')
def finish_data_request(request_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                        audit: Session = Depends(get_audit_db)):
    with CHANGING:
        request = _request(audit, request_id)
        _in_state(request, 'unfinished')
        _delete_what_it_covers(db, actor, request)
    return {'ok': True}


@router.post('/requests/{request_id}/copy', response_model=HeldData, summary='What we hold about the person who asked')
def copy_held_data(request_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
                   audit: Session = Depends(get_audit_db)):
    request = _request(audit, request_id)
    _in_state(request, 'to_answer')
    _write_step(db, actor, data_requests.COPIED, request_id)
    rows = db.scalars(select(NewsletterSubscriber).where(NewsletterSubscriber.id.in_(request.sign_up_ids))).all()
    return HeldData(
        address=_address(db, request),
        account=_provider(export_account, request.account_id, db) if request.account_id else None,
        newsletter_sign_ups=[HeldSignUp(signed_up_at=_parse_iso(row.subscribed_at), confirmed=bool(row.confirmed),
                                        left_at=_parse_iso(row.unsubscribed_at)) for row in rows],
        messages=[HeldMessage(sent_at=_parse_iso(row.received_at), page=row.page, message=row.message, link=row.evidence,
                              office=row.organisation, our_answer=row.answer)
                  for row in corrections.messages_held(db, request.message_ids)])


@router.post('/requests/{request_id}/close', summary='Mark a request as answered, or drop it')
def close_data_request(request_id: UUID, body: CloseDataRequest, actor: AdminUser = Depends(require_admin),
                       db: Session = Depends(get_db), audit: Session = Depends(get_audit_db)):
    with CHANGING:
        request = _request(audit, request_id)
        _in_state(request, *(('to_answer',) if body.how == 'answered' else ('to_answer', 'needs_second')))
        _write_step(db, actor, data_requests.ANSWERED if body.how == 'answered' else data_requests.DROPPED, request_id)
    return {'ok': True}


@router.get('/{user_id}', response_model=AdminUserDetail, summary='Get user details')
def get_user(user_id: UUID):
    uid = str(user_id)
    user = _auth_user(_provider(supabase_admin.get_user, uid), uid)
    return _detail(user, _profile_map([uid]).get(uid))


@router.patch('/{user_id}/roles', response_model=AdminUserMutation, summary='Update user roles (profiles.roles)')
def update_user_roles(user_id: UUID, body: UpdateRolesBody,
                            actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)):
    uid = str(user_id)
    new_roles = list(dict.fromkeys(role.strip() for role in body.roles))
    if any(not role for role in new_roles):
        raise HTTPException(422, 'Roles must be non-empty strings.')
    if UUID(actor.id) == user_id and 'admin' not in new_roles:
        raise HTTPException(400, 'You cannot remove the admin role from yourself.')
    # Load and validate identity before the irreversible provider call. Build the
    # response from its returned row; no fallible follow-up read after mutation.
    user = _auth_user(_provider(supabase_admin.get_user, uid), uid)
    old_profile = _provider(supabase_admin.get_profile, uid)
    if old_profile is None:
        raise HTTPException(404, 'Profile not found.')
    old_profile = _profile(old_profile, uid)
    if any(role not in _KNOWN_ROLES and role not in old_profile['roles'] for role in new_roles):
        raise HTTPException(422, 'Unknown roles cannot be granted.')
    with _ADMIN_CHANGES:
        if 'admin' in old_profile['roles'] and 'admin' not in new_roles:
            _still_admin(actor)
        updated = _profile(_provider(supabase_admin.update_profile_roles, uid, new_roles), uid)
    if set(updated['roles']) != set(new_roles):
        _bad_provider()
    audited = record_admin_action(db, actor=actor, action='users.update_roles', target_type='user',
                                 target_id=uid, payload={'old': old_profile['roles'], 'new': updated['roles']})
    return AdminUserMutation(**_detail(user, updated).model_dump(), ok=True, audit_recorded=audited is True)


def _erase_account(db: Session, user_id: UUID, actor: AdminUser) -> Optional[dict]:
    """Delete one account everywhere, or finish a deletion that stopped. Returns what the account was, if it was there."""
    uid = str(user_id)
    if UUID(actor.id) == user_id:
        raise HTTPException(400, 'You cannot delete yourself.')
    snapshot = None
    try:
        snapshot = _auth_user(_provider(supabase_admin.get_user, uid), uid)
    except HTTPException as error:
        if error.status_code != 404:
            raise
        resumed = resume_confirmed_erasure(db, user_id, lookup_auth=supabase_admin.get_user)
        if resumed != "erased":
            if resumed == "auth_lookup_unavailable":
                raise HTTPException(503, "Account deletion has not been verified.") from None
            raise
    if snapshot is not None:
        with _ADMIN_CHANGES:
            if _is_admin(uid):
                _still_admin(actor)
            try:
                _provider(coordinate_account_erasure, db, user_id, lookup_auth=supabase_admin.get_user,
                          delete_auth=lambda: _delete_ack(supabase_admin.delete_user(uid), uid))
            except CountyErasureDeferred:
                raise HTTPException(503, "Account erasure has not finished.") from None
    return snapshot


@router.delete('/{user_id}', summary='Delete a user')
def delete_user(user_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)):
    uid = str(user_id)
    snapshot = _erase_account(db, user_id, actor)
    audited = record_admin_action(
        db, actor=actor, action='users.delete', target_type='user', target_id=uid,
        payload={'deleted_email': snapshot.get('email'), 'deleted_created_at': snapshot.get('created_at')} if snapshot else None,
    )
    return {'ok': True, 'audit_recorded': audited is True}


@router.post('/{user_id}/send-reset', summary='Request password-reset email')
def send_reset(user_id: UUID, body: SendResetBody,
                     actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)):
    uid = str(user_id)
    user = _auth_user(_provider(supabase_admin.get_user, uid), uid)
    email = user.get('email')
    if not email:
        raise HTTPException(400, 'User has no email address.')
    _ack(_provider(supabase_admin.send_password_reset, email, redirect_to=body.redirect_to))
    # Redirect URLs may contain tokens. Record the target, never arbitrary URLs.
    audited = record_admin_action(db, actor=actor, action='users.send_reset', target_type='user',
                                 target_id=uid, payload={'email': email})
    return {'ok': True, 'email': email, 'audit_recorded': audited is True}
