"""One source, read because the owner asked for it on the admin pages.

GitHub's load calls this twice. ``--admit`` checks, before anything is read, that
the server asked for exactly this run and hasn't given it up. ``--execute`` then
reads the source through the same command, writer and checks as the night, and
works out every figure it would change.

A try writes what the source says, compares, and takes it all back. A load does
the same and stops before saving if the changes aren't the ones the owner saw.
"""
from __future__ import annotations

import logging
import os
import re
import sys
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Callable, Iterator, Optional

from .handed_in import CantTake, Taken, take
from .run_figures import MOST_SHOWN, READERS, Changes, Figures, compare, cra_rows, newest_period, opendata_rows, stalled_rows
from .source_plan import LEGACY_DOMAINS

logger = logging.getLogger("seeding.admin_run")

RUN_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
#: A run asked for longer ago than this doesn't begin, however late GitHub gets to it.
ADMIT_WITHIN = timedelta(minutes=15)
#: A try of the Auditor-General's findings only makes a plan, and loading them saves as it goes.
CANT_TELL = frozenset({"audits"})
#: Figures these give are forecasts, names or questions: the newest year in them isn't their report's.
NO_REPORT_YEAR = frozenset({"imf_weo", "county_officials", "learning_hub"})


class Stopped(RuntimeError):
    """We stopped it ourselves, before anything was saved."""

    def __init__(self, code: str):
        super().__init__(f"stopped before saving: {code}")
        self.code = code


def handed_in_file(source: str, sha256: str) -> Taken:
    """The checked bytes of a handed-in file, and the way this source takes them."""
    try:
        return take(source, sha256)
    except CantTake as no:
        raise Stopped(no.code) from None


# ── What a read would change ─────────────────────────────────────────────────

class Watch:
    """The figures before and after one read."""

    def __init__(self, source: str, *, load: bool, agreed: Optional[str] = None, going_back: bool = False):
        self.source = source
        self.load, self.agreed, self.going_back = load, agreed, going_back
        self.before: Figures = {}
        self.after: Figures = {}
        self.changes: Optional[Changes] = None
        self.job_id: Optional[int] = None
        self.stopped: Optional[str] = None
        self.file: Optional[Taken] = None

    def settle(self, before: Figures, after: Figures) -> None:
        """Work out the changes. Called before the first thing is saved."""
        if self.file is not None and not self.file.was_read:
            self.stop("file_not_read")
        if self.load and (code := _not_theirs(self.source)) is not None:
            self.stop(code if self.file is None else "file_not_understood")
        self.before, self.after, self.changes = before, after, compare(before, after)
        if self.going_back:
            # Exactly what that load changed, the other way round.
            if compare(after, before).sha256 != self.agreed:
                self.stop("changed_since")
        elif self.load and self.changes.sha256 != self.agreed:
            self.stop("report_changed")

    def stop(self, code: str) -> None:
        self.stopped = code
        raise Stopped(code)


@contextmanager
def _in_place_of(module: Any, name: str, stand_in: Callable) -> Iterator[None]:
    original = getattr(module, name)
    setattr(module, name, stand_in)
    try:
        yield
    finally:
        setattr(module, name, original)


def _stored(session, *extractors: str) -> Any:
    from sqlalchemy import select

    from models import Extraction

    return session.scalar(select(Extraction.extracted_json).where(Extraction.extractor.in_(extractors))
                          .order_by(Extraction.id.desc()).limit(1))


def _not_theirs(source: str) -> Optional[str]:
    """Why what was just read isn't the publisher's own, as a night would say it. ``None`` when it is.

    A site can go down between the try and the load, and our own copy can hold the same figures.
    """
    from services.night_reasons import judge

    from . import freshness
    from .publisher_outage import KEY

    came, silent = freshness.get(source), freshness.get_no_answer(source)
    ours = came["mode"] == freshness.FIXTURE and not freshness.is_curated_reference(source, came["mode"], came.get("reason"))
    if not (ours or silent):
        return None
    _, why = judge(source, status="completed_with_errors", errors=[], minutes=None,
                   meta={"source_detail": came.get("detail"), **({KEY: silent} if silent else {})})
    return why["code"]


def held(source: str, session) -> Figures:
    """What the database holds of this source now."""
    if source == "cra":
        from .domains.cra.parser import EXTRACTOR

        stored = _stored(session, EXTRACTOR)
        return cra_rows(stored) if stored else {}
    if source == "opendata":
        from .domains.opendata.parser import EDITION_EXTRACTOR, EXTRACTOR

        stored = _stored(session, EXTRACTOR, EDITION_EXTRACTOR)
        return opendata_rows(stored) if stored else {}
    return READERS[source](session)


def _seen_where_it_is_written(source: str, watch: Watch) -> Any:
    """The sources whose writer saves by itself or writes nothing in a try: compared as they are handed over."""
    if source == "stalled_projects":
        from .domains.stalled_projects import writer

        real_write, real_clear = writer.write, writer.clear_owned_keys

        def write(counties, edition, db_session, dry_run=False):
            before, after = _stalled(db_session, counties, edition)
            watch.settle(before, after)
            return real_write(counties, edition, db_session, dry_run=dry_run)

        def clear_owned_keys(db_session, dry_run=False, **more):
            # A report we couldn't read changes nothing from here. The night may still tidy up.
            return real_clear(db_session, dry_run=True, **more)

        stack = ExitStack()
        stack.enter_context(_in_place_of(writer, "write", write))
        stack.enter_context(_in_place_of(writer, "clear_owned_keys", clear_owned_keys))
        return stack
    if source == "cra":
        from .domains.cra import writer
        from .domains.cra.parser import EXTRACTOR

        names, rows = (EXTRACTOR,), cra_rows
    else:
        from .domains.opendata import writer
        from .domains.opendata.parser import EDITION_EXTRACTOR, EXTRACTOR

        names, rows = (EXTRACTOR, EDITION_EXTRACTOR), opendata_rows
    real_persist = writer.persist

    def persist(session, context, payload, parsed, fetched_at, **more):
        stored = _stored(session, *names)
        watch.settle(rows(stored) if stored else {}, rows(parsed))
        return real_persist(session, context, payload, parsed, fetched_at, **more)

    return _in_place_of(writer, "persist", persist)


def _stalled(session, counties, edition) -> tuple[Figures, Figures]:
    """What each county's page shows now, and what it would show. By the writer's own matching."""
    from .domains.stalled_projects import writer

    by_name = {county["county"]: county for county in counties}
    now, then = [], []
    with writer._project_transaction(session, dry_run=True) as entities:
        for entity in entities:
            name = writer.normalise_county(writer.OFFICIAL_COUNTY_CODES[writer.official_county_code(entity.canonical_name)])
            county = by_name.get(name) if name else None
            now.append((entity.slug, entity.canonical_name, (entity.meta or {}).get(writer.OWNED_PREFIX)))
            if county is not None:
                then.append((entity.slug, entity.canonical_name, writer.build_county_block(county, edition)))
    return stalled_rows(now), stalled_rows(then)


@contextmanager
def _written_for_real(source: str) -> Iterator[None]:
    """In a try, these would only count. They write, and the command takes it back at the end."""
    if source == "pending_bills":
        from .domains.pending_bills import writer

        real = writer.write_pending_bills

        def write(**given):
            # The two left out prove which job wrote it, and a try's job writes nothing that stays.
            return real(**{**given, "dry_run": False, "context": None, "native_report_authority": None})

        with _in_place_of(writer, "write_pending_bills", write):
            yield
    elif source == "imf_weo":
        from .domains.imf_weo import writer

        real_persist = writer.persist_imf_weo
        with _in_place_of(writer, "persist_imf_weo",
                          lambda session, records, context: real_persist(session, records, replace(context, dry_run=False))):
            yield
    elif source == "counties_budget":
        from .domains import counties_budget

        real_remove = counties_budget.remove_formula_rows
        with _in_place_of(counties_budget, "remove_formula_rows", lambda session, **_: real_remove(session)):
            yield
    else:
        yield


def _counties_of_the_census(session, settings, result):
    """A try of the population leaves the counties out. Read them too, and keep nothing."""
    from sqlalchemy import select

    from models import Country
    from services.receipt_store import LocalReceiptStore

    from .domains.population import census_counties
    from .http_client import create_http_client

    country_id = session.scalar(select(Country.id).where(Country.iso_code == "KEN"))
    if country_id is None:
        return result
    with TemporaryDirectory(prefix="admin-run-") as folder, create_http_client(settings) as client:
        client.receipt_store = LocalReceiptStore(Path(folder))
        census = census_counties.load_census_population(session, client, settings, country_id=country_id)
    return result.model_copy(update={
        "items_processed": result.items_processed + census.processed,
        "items_created": result.items_created + census.created,
        "items_updated": result.items_updated + census.updated,
        "errors": [*result.errors, *census.errors]})


def watched(source: str, handler: Callable, watch: Watch, run_id: str) -> Callable:
    """The source's own reader, with its figures compared before the command saves or takes back."""
    def run(session, settings, context):
        watch.job_id = context.job_id
        reader = READERS.get(source)
        if watch.load and source not in CANT_TELL:
            from .old_figures import keep_with

            keep_with(session, run_id, lambda db: held(source, db), failed=lambda: setattr(watch, "stopped", "old_not_kept"))
        if source in CANT_TELL:
            if watch.load:
                watch.stopped = "cant_tell_changes"
                raise Stopped(watch.stopped)
            result = handler(session=session, settings=settings, context=context)
        elif source in SEEN_WHERE_WRITTEN:
            with _seen_where_it_is_written(source, watch):
                result = handler(session=session, settings=settings, context=context)
        else:
            before = reader(session)
            session.rollback()  # the download can take minutes, and nothing should wait on us meanwhile
            if watch.load:
                result = handler(session=session, settings=settings, context=context)
            else:
                with _written_for_real(source):
                    result = handler(session=session, settings=settings, context=context)
                    if source == "population":
                        result = _counties_of_the_census(session, settings, result)
            session.flush()
            watch.settle(before, reader(session))
        if result is not None:
            # So a page about the nights never takes this for a night's own record.
            result.metadata["admin_run_id"] = run_id
        return result
    return run


def going_back(source: str, load: dict, asked_by: str, watch: Watch, run_id: str) -> Callable:
    """In place of the source's own reader: nothing is downloaded, and that load's old figures go back."""
    def run(session, settings, context):
        from sqlalchemy.exc import IntegrityError

        from .night_switches import FEWEST
        from .old_figures import CantGoBack, fingerprint, put_back
        from .run_records import add_switch, off_at, read_switches
        from .types import DomainRunResult

        started = datetime.now(timezone.utc)
        watch.job_id = context.job_id
        before = held(source, session)
        if fingerprint(before) != load["kept"]["figures"]:
            watch.stop("changed_since")
        try:
            put_back(session, load["id"])
        except (CantGoBack, IntegrityError):  # something has been built on them since
            watch.stop("changed_since")
        watch.settle(before, held(source, session))
        if source in LEGACY_DOMAINS:
            off = off_at(read_switches(session), started)
            if source not in off:
                if len(LEGACY_DOMAINS) - len(off) <= FEWEST:
                    watch.stop("last_ones")
                # The next night would load the new ones again. Saved with the figures, or not at all.
                add_switch(session, source, False, by=asked_by, at=started, save=False)
        changes = watch.changes
        return DomainRunResult(domain=source, dry_run=False, started_at=started, items_processed=changes.total,
                               items_updated=changes.changed,
                               metadata={"admin_run_id": run_id, "put_back": {"run": run_id, "load": load["id"]}})
    return run


SEEN_WHERE_WRITTEN = frozenset({"stalled_projects", "cra", "opendata"})


# ── What came of it ──────────────────────────────────────────────────────────

def _files(meta: dict) -> list[dict]:
    from . import saved_reports

    files = [{"url": entry["url"], "sha256": entry["sha256"], "bytes": entry["bytes"], "handed_in": False}
             for entry in filter(None, map(saved_reports._entry, meta.get(saved_reports.KEY) or []))]
    url, sha256 = meta.get("source_url"), meta.get("artifact_sha256")
    if not files and isinstance(url, str) and url.startswith("https://") and isinstance(sha256, str):
        files.append({"url": url, "sha256": sha256, "bytes": None, "handed_in": False})
    return files


def outcome(source: str, job: Any, watch: Watch) -> dict:
    """The run's row once the command is done: its state, and the figures it read and would change."""
    from services.night_reasons import judge

    from .freshness import LIVE, PARTIAL

    status = getattr(getattr(job, "status", None), "value", None)
    done = {"job_id": job.id if job is not None else None}
    if watch.stopped or job is None:
        return {**done, "state": "failed", "reason": {"code": watch.stopped or "not_read"}}
    meta = job.meta if isinstance(job.meta, dict) else {}
    told = watch.changes is not None
    took = (job.finished_at - job.started_at).total_seconds() / 60 if job.finished_at and job.started_at else None
    came, _ = judge(source, status=status or "", errors=job.errors, meta=meta, minutes=took)
    # A night calls a report it refused part of failed. Here the rest of it can be shown, with how much was refused.
    in_part = came == "failed" and status == "completed_with_errors" and meta.get("source_mode") in (LIVE, PARTIAL)
    if came != "loaded" and not in_part or not job.items_processed and source not in CANT_TELL:
        # Why is read from its record, where the night's reasons come from too. Those are about a site, not a file.
        return {**done, "state": "failed", **({"reason": {"code": "file_not_understood"}} if watch.file else {})}
    result: dict[str, Any] = {"files": _files(meta), "refused": len(job.errors or [])}
    if watch.file:
        result |= {"files": [watch.file.as_read()], "handed_in": watch.file.what_we_saw()}
    if not told:
        result |= {"report": None, "read": None, "same": None, "would_change": None, "counts": None,
                   "changes": [], "changes_total": None, "cant_tell": "plan_only" if source in CANT_TELL else "not_compared"}
        return {**done, "state": "finished", "result": result}
    changes = watch.changes
    same = job.items_processed - changes.changed - changes.added
    result |= {
        "report": None if source in NO_REPORT_YEAR or watch.going_back else newest_period(watch.after),
        "read": None if watch.going_back else job.items_processed,  # nothing was read to go back
        "same": same if same >= 0 and not job.errors and not watch.going_back else None,
        "would_change": changes.total,
        "counts": {"changed": changes.changed, "added": changes.added, "gone": changes.gone},
        "changes": changes.rows[:MOST_SHOWN], "changes_total": changes.total, "cant_tell": None}
    return {**done, "state": "finished", "result": result, "changes_sha256": changes.sha256}


# ── What GitHub calls ────────────────────────────────────────────────────────

def _asked() -> tuple[str, str, bool, str, int]:
    """Who asked for what, from the workflow. Anything odd stops here."""
    run_id, source = os.environ.get("SEED_PLAN_ADMIN_RUN", ""), os.environ.get("SEED_PLAN_DOMAIN", "")
    dry_run, sha = os.environ.get("SEED_PLAN_DRY_RUN", ""), os.environ.get("GITHUB_SHA", "")
    github_run = os.environ.get("GITHUB_RUN_ID", "")
    if (RUN_ID.fullmatch(run_id) is None or dry_run not in ("true", "false")
            or re.fullmatch(r"[0-9a-f]{40}", sha) is None or re.fullmatch(r"[1-9][0-9]{0,17}", github_run) is None):
        raise ValueError("The run's own details are missing or malformed")
    return run_id, source, dry_run == "true", sha, int(github_run)


def admit() -> int:
    from database import SessionLocal

    from .run_records import admit_run

    run_id, source, dry_run, sha, github_run = _asked()
    with SessionLocal() as db:
        if admit_run(db, run_id, source=source, dry_run=dry_run, release_sha=sha, github_run_id=github_run,
                     now=datetime.now(timezone.utc), within=ADMIT_WITHIN):
            print("The server asked for this run.")
            return 0
    print("The server didn't ask for this run, or has given it up.", file=sys.stderr)
    return 1


def _on_the_file(handler: Callable, watch: Watch) -> Callable:
    """The reader itself, or the reader on the file the owner handed in."""
    if watch.file is None:
        return handler
    reader = watch.file.reader(handler)

    def run(**given):
        try:
            return reader(**given)
        except CantTake as no:
            watch.stop(no.code)
    return run


def execute(command: list[str]) -> int:
    """Run the night's own command for one source, and keep what came of it."""
    from database import SessionLocal
    from models import IngestionJob

    from . import cli
    from .registries import REGISTRY, load_builtin_domains
    from .run_records import NEW_REPORTS, WHOLE_LOAD, change_run, read_run

    run_id, source, dry_run, sha, github_run = _asked()
    with SessionLocal() as db:
        row = read_run(db, run_id)
        if (row is None or row["state"] != "started" or row["github_run_id"] != github_run or row["source"] != source
                or row["release_sha"] != sha or (row["kind"] == "try") is not dry_run):
            raise ValueError("The server's record of this run differs")
        follows = read_run(db, row["of_run"]) if row["of_run"] else None
    if source == WHOLE_LOAD:
        return _whole_load(command, run_id)
    if source == NEW_REPORTS:
        return _new_reports(run_id, row["file_sha256"])
    back = row["kind"] == "put_back"
    if back and not (follows and follows["source"] == source and follows["kind"] == "load" and follows["kept"]):
        raise ValueError("There is no such load to put back")
    watch = (Watch(source, load=False, agreed=follows["kept"]["changes"], going_back=True) if back
             else Watch(source, load=not dry_run, agreed=follows["changes_sha256"] if follows else None))
    code = 1
    try:
        if row["file_sha256"]:
            watch.file = handed_in_file(source, row["file_sha256"])
        load_builtin_domains()
        handler = REGISTRY._handlers[source]
        REGISTRY._handlers[source] = (going_back(source, follows, row["asked_by"], watch, run_id) if back
                                      else watched(source, _on_the_file(handler, watch), watch, run_id))
        try:
            code = cli.main(command)
        finally:
            REGISTRY._handlers[source] = handler
    except Stopped as stop:
        watch.stopped = stop.code
    finally:
        with SessionLocal() as db:
            job = db.get(IngestionJob, watch.job_id) if watch.job_id else None
            change_run(db, run_id, only_from=("started",), finished_at=datetime.now(timezone.utc),
                       **outcome(source, job, watch))
    return code


def _whole_load(command: list[str], run_id: str) -> int:
    """The night's own command, as the night runs it. What came of each source is in its own record."""
    from sqlalchemy import func, select

    from database import SessionLocal
    from models import IngestionJob

    from . import cli
    from .run_records import change_run

    with SessionLocal() as db:
        before = db.scalar(select(func.max(IngestionJob.id))) or 0
    try:
        return cli.main(command)
    finally:
        with SessionLocal() as db:
            read = db.scalar(select(IngestionJob.id).where(IngestionJob.id > before, IngestionJob.dry_run.is_(False)).limit(1))
            change_run(db, run_id, only_from=("started",), finished_at=datetime.now(timezone.utc),
                       **({"state": "finished"} if read else {"state": "failed", "reason": {"code": "not_read"}}))


#: Why there is no new report to look at, in the words a source's run has for the same.
WHY_NOT_GIVEN = {"asked_human": "publisher_asked_human", "turned_away": "publisher_turned_away",
                 "no_answer": "publisher_down", "not_read": "no_report_listed"}


def _new_reports(run_id: str, sha256: Optional[str]) -> int:
    """One report the owner asked us to read, or another look at the publisher's lists. Readers see none of it."""
    from database import SessionLocal

    from . import new_reports
    from .run_records import change_run

    read, code = [], "not_read"
    try:
        if sha256:
            read = [new_reports.read_file(sha256)]
        else:
            done = new_reports.look_and_read()
            read = done["read"]
            code = next((WHY_NOT_GIVEN[came] for came in done["came"].values() if came != "looked"), None)
    except new_reports.NotGiven as no:
        code = WHY_NOT_GIVEN[no.came]
    except CantTake as no:
        code = no.code
    except Exception as error:
        # The class only: this record is public, and a database error can carry its address.
        logger.error("The report could not be read (%s)", type(error).__name__)
    went = bool(read) or code is None
    with SessionLocal() as db:
        change_run(db, run_id, only_from=("started",), finished_at=datetime.now(timezone.utc),
                   **({"state": "finished", "result": {"reports": [{"id": row["id"], "state": row["state"]} for row in read]}}
                      if went else {"state": "failed", "reason": {"code": code}}))
    return 0 if went else 1


def main(argv: Optional[list[str]] = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    try:
        if argv == ["--admit"]:
            return admit()
        if argv[:1] == ["--execute"]:
            return execute(argv[1:])
        raise ValueError("Expected --admit or --execute")
    except ValueError as error:
        print(f"Run refused: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
