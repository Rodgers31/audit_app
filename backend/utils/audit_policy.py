"""Bounded administrator audit payload policy, independent of storage/auth."""
import re
from datetime import date, datetime
from typing import Any, Mapping
from uuid import UUID

_COVERS = ("account", "sign_up", "messages")

#: The boxes on the Alerts page, and the events an email can be about.
ALERT_CHOICES = ("load_not_started", "site_down", "three_nights", "post_not_out", "mistake_reported", "post_waiting", "morning")
_ALERT_EVENTS = frozenset((*ALERT_CHOICES, "site_back"))


def safe_audit_payload(action: str, payload: Any) -> dict:
    """Keep only bounded evidence fields used by current callers, also on read.

    Unknown fields/actions are omitted rather than guessing whether an arbitrary
    string contains credentials. Existing legacy rows receive the same policy.
    Redirects may carry recovery tokens even in paths, so never retain them.
    """
    if not isinstance(payload, Mapping):
        return {"_redacted": "Unsupported payload"}
    result: dict[str, Any] = {}
    if action == "users.update_roles":
        for key in ("old", "new"):
            roles = payload.get(key)
            if isinstance(roles, list) and len(roles) <= 20:
                result[key] = [r if isinstance(r, str) and r in {"admin", "citizen"} else "[redacted role]" for r in roles]
    elif action in {"users.delete", "users.send_reset"}:
        key = "deleted_email" if action == "users.delete" else "email"
        email = payload.get(key)
        if isinstance(email, str) and len(email) <= 255 and re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", email):
            result[key] = email
        if action == "users.delete":
            value = payload.get("deleted_created_at")
            if isinstance(value, str) and len(value) <= 40:
                try:
                    result["deleted_created_at"] = datetime.fromisoformat(value.replace("Z", "+00:00")).isoformat()
                except ValueError:
                    pass
        elif "redirect_to" in payload:
            result["redirect_to"] = "[redacted]" if payload["redirect_to"] else None
    elif action == "etl.trigger":
        job_id = payload.get("job_id")
        if type(job_id) is int and 0 < job_id <= 2**31 - 1:
            result["job_id"] = job_id
        if type(payload.get("dry_run")) is bool:
            result["dry_run"] = payload["dry_run"]
    elif action in {"sources.try_asked", "sources.load_asked", "sources.all_asked", "sources.put_back_asked"}:
        try:
            result["run"] = str(UUID(payload["run"]))
        except (KeyError, TypeError, ValueError, AttributeError):
            pass
    elif action in {"reports.handed_in", "reports.thrown_away"}:
        # Which report, and which file exactly. Never a link to it.
        for key, shape in (("kind", "county|national"), ("year", r"20\d\d/\d\d"), ("part", "Q1|H1|9M|"), ("sha256", "[0-9a-f]{64}")):
            value = payload.get(key)
            if isinstance(value, str) and re.fullmatch(shape, value):
                result[key] = value
    elif action in {"reports.put_up", "reports.put_back", "reports.note_saved", "reports.note_taken_off", "reports.confirmed",
                    "reports.read_asked"}:
        # Which report, and never the words of a note.
        for key, shape in (("kind", "county|national"), ("year", r"20\d\d/\d\d"), ("part", "first-[369]-months|"),
                           ("sha256", "[0-9a-f]{64}"), ("what", "budget_stages|unpaid_bills"), ("answer", "right|left_out|")):
            value = payload.get(key)
            if isinstance(value, str) and re.fullmatch(shape, value):
                result[key] = value
    elif action == "privacy.request_added":
        # Numbers only. The address of the person who asked is never kept.
        if payload.get("kind") in {"see", "delete"}:
            result["kind"] = payload["kind"]
        if isinstance(payload.get("covers"), list):
            result["covers"] = [part for part in _COVERS if part in payload["covers"]]
        ids = payload.get("sign_up_ids")
        if isinstance(ids, list) and len(ids) <= 20 and all(type(i) is int and 0 < i <= 2**31 - 1 for i in ids):
            result["sign_up_ids"] = ids
        ids = payload.get("message_ids")
        if isinstance(ids, list) and len(ids) <= 20 and all(isinstance(i, str) and re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", i) for i in ids):
            result["message_ids"] = ids
        for key, read in (("asked_on", date.fromisoformat), ("account_id", UUID)):
            try:
                result[key] = str(read(payload[key]))
            except (KeyError, TypeError, ValueError, AttributeError):
                pass
    elif action == "privacy.request_done" and isinstance(payload.get("removed"), list):
        result["removed"] = [part for part in _COVERS if part in payload["removed"]]
    elif action == "alerts.settings":
        result = {key: payload[key] for key in ALERT_CHOICES if type(payload.get(key)) is bool}
        zone = payload.get("time_zone")
        if isinstance(zone, str) and re.fullmatch(r"[A-Za-z0-9_+/-]{1,64}", zone):
            result["time_zone"] = zone
        if payload.get("changed") in ALERT_CHOICES:
            result["changed"] = payload["changed"]
    elif action == "alerts.sent":
        if payload.get("event") in _ALERT_EVENTS:
            result["event"] = payload["event"]
        if payload.get("outcome") in {"sending", "sent", "not_sent"}:
            result["outcome"] = payload["outcome"]
        items = payload.get("items")
        if (isinstance(items, list) and len(items) <= 200
                and all(isinstance(item, str) and re.fullmatch(r"[A-Za-z0-9_:-]{1,80}", item) for item in items)):
            result["items"] = list(items)
        result |= {key: payload[key] for key in ("people", "reached")
                   if type(payload.get(key)) is int and 0 <= payload[key] <= 10_000}
    elif action in {"sources.page_added", "sources.files_cleared"}:
        key = "page" if action == "sources.page_added" else "files"
        if type(payload.get(key)) is int and 0 < payload[key] <= 10_000:
            result[key] = payload[key]
    elif action == "mistakes.done":
        # What became of a report. Never a word of it, or of the person who sent it.
        result = {key: payload[key] for key in ("published", "answered") if type(payload.get(key)) is bool}
        if payload.get("verdict") in {"they_right", "we_right", "no_figure"}:
            result["verdict"] = payload["verdict"]
    elif action == "mistakes.details_deleted" and type(payload.get("reports")) is int and 0 < payload["reports"] <= 1_000_000:
        result["reports"] = payload["reports"]
    if set(payload) - set(result):
        result["_redacted"] = "Unsupported fields omitted"
    return result

