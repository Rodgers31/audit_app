"""The figures a load replaced, kept with it, and the way back to them.

Just before a load is saved, its own connection sees the new rows and any other
connection still sees the old ones. So every row it touched is known exactly as
it was and as it became. Both are saved together with the load, or neither is.

Going back changes only what that load changed. A county's row holds what five
sources know about it, so there only that load's own parts go back.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from sqlalchemy import event, text
from sqlalchemy.orm import Session

from .run_figures import Figures, compare
from .run_records import row_table as ROWS, runs_table as RUNS

#: What other rows lean on, each after what it leans on itself.
LEANED_ON = ("countries", "entities", "fiscal_periods", "source_documents", "extractions")
#: Every table that holds a figure a page shows.
FIGURES = (
    "audits", "budget_lines", "county_debt_instruments", "county_debt_observations", "debt_instruments", "debt_timeline",
    "economic_indicators", "fiscal_summaries", "gdp_data", "imf_weo_observations", "loans",
    "parliament_source_documents", "population_data", "poverty_indices", "quick_questions", "revenue_by_source",
)
KEPT = (*LEANED_ON, *FIGURES)
#: More than one source writes in the same row of these.
SHARED = frozenset({"countries", "entities", "fiscal_periods", "source_documents"})
#: The load's own notes and what follows from it. They are not figures, and stay.
_NOTES = ("ingestion_jobs", "seeding_domain_claims")
_NOTES_BEGIN = ("admin_", "etl_", "social_", "county_follow_")


class CantKeep(Exception):
    """The old figures could not be kept whole, so nothing may be loaded."""


class CantGoBack(Exception):
    """What that load left is no longer there as it left it."""


def _written(session: Session) -> dict[str, int]:
    """The tables with figures this transaction wrote in, and how many rows it deleted from each."""
    found = {}
    for schema, name, deleted in session.execute(text(
            "SELECT schemaname, relname, n_tup_del FROM pg_stat_xact_user_tables WHERE n_tup_ins + n_tup_upd + n_tup_del > 0")):
        if schema == "auditgava_private" or schema == "public" and (name in _NOTES or name.startswith(_NOTES_BEGIN)):
            continue
        if schema != "public" or name not in KEPT:
            raise CantKeep(f"{schema}.{name}")
        found[name] = deleted
    return found


def _rows(session: Session, table: str, ids: list[int]) -> dict[int, str]:
    """As text, so no number loses a digit on the way."""
    return dict(session.execute(text(f"SELECT id, to_jsonb(t)::text FROM public.{table} t WHERE id = ANY(:ids)"), {"ids": ids}).all())


def _keep(session: Session, other: Session, run_id: str) -> None:
    for table, deleted in _written(session).items():
        # Ours are the rows no older than this transaction. Somebody else's among them come out the same twice.
        ids = list(session.scalars(text(
            f"SELECT id FROM public.{table} WHERE age(xmin) <= age(pg_current_xact_id()::xid)")))
        if deleted:
            now = set(session.scalars(text(f"SELECT id FROM public.{table}")))
            ids += [id for id in other.scalars(text(f"SELECT id FROM public.{table}")) if id not in now]
        was, became = _rows(other, table, ids), _rows(session, table, ids)
        changed = [{"run": run_id, "table": table, "id": id, "was": was.get(id), "became": became.get(id)}
                   for id in ids if was.get(id) != became.get(id)]
        if changed:
            session.execute(text(f"""
                INSERT INTO {ROWS} (run_id, table_name, row_id, was, became)
                VALUES (:run, :table, :id, CAST(:was AS jsonb), CAST(:became AS jsonb))
                ON CONFLICT (run_id, table_name, row_id) DO UPDATE SET became = excluded.became"""), changed)


def fingerprint(figures: Figures) -> str:
    return compare({}, figures).sha256


def keep_with(session: Session, run_id: str, look: Callable[[Any], Figures], *, failed: Callable[[], None]) -> None:
    """From now on, whatever this session saves is kept with the run, as it was and as it became.

    If that can't be done, ``failed`` is told and nothing is saved: the page promised a way back.
    """
    kept: dict[str, Figures] = {}

    def before_commit(session: Session) -> None:
        session.flush()
        if session.scalar(text("SELECT pg_current_xact_id_if_assigned()::text")) is None:
            return
        with Session(bind=session.get_bind(), autoflush=False) as other:
            other.execute(text("SET TRANSACTION READ ONLY"))
            kept.setdefault("was", look(other))
            _keep(session, other, run_id)
        now = look(session)
        session.execute(text(f"UPDATE {RUNS} SET kept = jsonb_build_object('figures', CAST(:figures AS text), 'changes', "
                             "CAST(:changes AS text)) WHERE id = :run"),
                        {"figures": fingerprint(now), "changes": compare(kept["was"], now).sha256, "run": run_id})

    @event.listens_for(session, "before_commit")
    def or_nothing(session: Session) -> None:
        try:
            before_commit(session)
        except Exception:
            failed()
            raise


def was_put_back(job: Any) -> bool:
    """A run that put old figures back. It read no publisher, and is not called a read anywhere."""
    meta = job.meta if isinstance(job.meta, dict) else {}
    told = meta.get("put_back")
    return (isinstance(told, dict) and set(told) == {"run", "load"}
            and all(isinstance(id, str) and re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", id) for id in told.values())
            and meta.get("source_mode") == "unknown" and getattr(job.status, "value", job.status) == "completed"
            and not job.errors and job.dry_run is False and type(job.items_processed) is int and job.items_processed > 0)


# ── The way back ─────────────────────────────────────────────────────────────

#: The parts of a shared row that the load changed, as they were. What it holds from others stays as it is now.
_ONLY_ITS_OWN = """
    SELECT to_jsonb(t) || coalesce((
        SELECT jsonb_object_agg(k, CASE
            WHEN k = 'metadata' AND jsonb_typeof(r.was->k) = 'object' AND jsonb_typeof(r.became->k) = 'object'
                 AND jsonb_typeof(to_jsonb(t)->k) = 'object'
            THEN (to_jsonb(t)->k) - ARRAY(SELECT m FROM jsonb_object_keys((r.was->k) || (r.became->k)) m
                                          WHERE r.was->k->m IS DISTINCT FROM r.became->k->m)
                 || coalesce((SELECT jsonb_object_agg(m, r.was->k->m) FROM jsonb_object_keys(r.was->k) m
                              WHERE r.was->k->m IS DISTINCT FROM r.became->k->m), '{}')
            ELSE r.was->k END)
        FROM jsonb_object_keys(r.was) k WHERE r.was->k IS DISTINCT FROM r.became->k), '{}')
"""


def _columns(session: Session, table: str) -> list[str]:
    return list(session.scalars(text("SELECT quote_ident(attname) FROM pg_attribute WHERE attrelid = CAST(:t AS regclass) "
                                     "AND attnum > 0 AND NOT attisdropped ORDER BY attnum"), {"t": f"public.{table}"}))


def _leans(session: Session, table: str) -> str:
    """Nothing points at this row any more."""
    found = session.execute(text("""
        SELECT c.conrelid::regclass::text, quote_ident(a.attname) FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = CAST(:t AS regclass)"""), {"t": f"public.{table}"}).all()
    return "".join(f" AND NOT EXISTS (SELECT 1 FROM {other} o WHERE o.{column} = t.id)" for other, column in found)


def put_back(session: Session, load: str) -> None:
    """Every row that load touched, as it was before. Needs ``kept`` to be checked first, and the figures after."""
    given = {"load": load}
    mine = f"FROM {ROWS} r WHERE r.run_id = :load AND r.table_name = "
    touched = set(session.scalars(text(f"SELECT DISTINCT table_name FROM {ROWS} WHERE run_id = :load"), given))
    if not touched or not touched <= set(KEPT):
        raise CantGoBack("nothing kept")
    for table in touched:
        session.execute(text(f"SELECT id FROM public.{table} WHERE id IN (SELECT row_id {mine}'{table}') ORDER BY id FOR UPDATE"), given)
        if session.scalar(text(f"""SELECT EXISTS (SELECT 1 {mine}'{table}'
                AND (r.became IS NULL) = EXISTS (SELECT 1 FROM public.{table} t WHERE t.id = r.row_id))"""), given):
            raise CantGoBack(table)

    def take_out(table: str, unless_needed: bool) -> None:
        session.execute(text(f"DELETE FROM public.{table} t WHERE id IN (SELECT row_id {mine}'{table}' AND r.was IS NULL)"
                             + (_leans(session, table) if unless_needed else "")), given)

    def as_it_was(table: str) -> None:
        columns = _columns(session, table)
        want = _ONLY_ITS_OWN if table in SHARED else "SELECT r.was"
        session.execute(text(f"""
            UPDATE public.{table} t SET ({', '.join(columns)}) = (
                SELECT {', '.join(f'w.{column}' for column in columns)}
                FROM jsonb_populate_record(t, ({want})) w)
            FROM {ROWS} r WHERE r.run_id = :load AND r.table_name = '{table}' AND r.row_id = t.id
              AND r.was IS NOT NULL AND r.became IS NOT NULL"""), given)
        session.execute(text(f"""INSERT INTO public.{table} SELECT w.* FROM {ROWS} r,
            LATERAL jsonb_populate_record(NULL::public.{table}, r.was) w
            WHERE r.run_id = :load AND r.table_name = '{table}' AND r.became IS NULL"""), given)

    session.flush()
    for table in FIGURES:
        if table in touched:
            take_out(table, False)
    for table in KEPT:
        if table in touched:
            as_it_was(table)
    for table in reversed(LEANED_ON):
        if table in touched:
            take_out(table, True)
    session.expire_all()
