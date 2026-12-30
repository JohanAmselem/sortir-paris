"""
Scraping orchestrator (GitHub Actions entry point).

Usage:
    python cron.py --group official            # one matrix group
    python cron.py --source paris_opendata     # one (or several, comma-separated) sources
    python cron.py --all                       # every enabled source
    python cron.py --post                      # geocode, venue links, promote, series, dedup, categories, expiry
    python cron.py --links                     # booking pages of the ~100 events we recommend
    python cron.py --source dice --dry-run     # fetch + validate only, no database
    python cron.py --list

Exit code 1 when:
  - a key source (paris_opendata, openagenda) returns 0 events,
  - a source drops > 60 % vs its last successful run (when that run had ≥ 20 events),
    (a site known to refuse us, SourceSpec.blocked, is only listed)
  - a source crashes before producing anything,
  - an enabled source had no successful run for 3 days (--post; known blocked sites are only listed),
  - more than 25 % of the live catalogue has not been seen again for 14 days (--post, nothing is hidden),
  - a --post step fails.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
import traceback
from collections import Counter, defaultdict
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from dotenv import load_dotenv

load_dotenv()

from sources import GROUPS, SOURCES, select  # noqa: E402
from utils.http import BudgetExceeded, set_budget  # noqa: E402
from utils.series import collapse_series  # noqa: E402

SESSIONS_DROP_ALERT = 5  # shows of one source whose session list collapses in one run
DROP_THRESHOLD = 0.6
DROP_MIN_PREVIOUS = 20
SILENT_DAYS = 3


def collect(spec) -> tuple:
    """Run a spider within its budget. Returns (events, crashed, error_messages)."""
    events, errors, crashed = [], [], False
    set_budget(spec.budget)
    try:
        for ev in spec.fetch() or []:
            events.append(ev)
    except BudgetExceeded:
        errors.append(f"time budget of {spec.budget}s exhausted after {len(events)} events")
        print(f"  [{spec.name}] budget exhausted — keeping {len(events)} events")
    except Exception as e:
        crashed = True
        errors.append(f"{type(e).__name__}: {e}")
        print(f"  [{spec.name}] CRASH: {e}")
        traceback.print_exc()
    finally:
        set_budget(None)
    return events, crashed, errors


def dry_run_report(name: str, events: list) -> None:
    from validation import decide_status, validate

    statuses, reasons = Counter(), Counter()
    for ev in events:
        _, hard, soft, score = validate(ev)
        statuses[decide_status(hard, score)] += 1
        reasons.update(hard + soft)
    print(f"  [{name}] {len(events)} events — status {dict(statuses)}")
    print(f"  [{name}] reasons {dict(reasons.most_common(12))}")
    for ev in events[:3]:
        print(f"    · {ev.get('start_date')} | {ev.get('title', '')[:70]} | {ev.get('venue_name')} "
              f"| {ev.get('price_status')} {ev.get('price_min')}-{ev.get('price_max')}")


def is_known_refusal(spec, found: int, last_ok, now=None) -> bool:
    """Zero events from a site known to refuse us (SourceSpec.blocked): expected, not a failure.

    Only once it has been silent for SILENT_DAYS days: if the site answers again and then stops,
    the usual alerts come back by themselves."""
    if not spec.blocked or found:
        return False
    now = now or datetime.now(timezone.utc)
    return last_ok is None or (now - last_ok).total_seconds() > SILENT_DAYS * 86400


def run_sources(specs, dry_run: bool = False) -> list:
    """Run sources sequentially. Returns list of health problems (strings)."""
    problems, known, last_ok = [], [], {}
    conn = None
    if not dry_run:
        from pipelines.ingest import get_db_connection

        conn = get_db_connection()
        if any(s.blocked for s in specs):
            last_ok = latest_successes(conn)

    for spec in specs:
        missing = [v for v in spec.env if not os.getenv(v)]
        if missing:
            print(f"\n[{spec.name}] skipped: missing env {', '.join(missing)}")
            continue
        print(f"\n{'#' * 60}\n# {spec.name} (group {spec.group}, budget {spec.budget}s)\n{'#' * 60}")
        t0 = time.monotonic()
        started_at = datetime.now(timezone.utc)  # real start time, written in ingestion_logs
        events, crashed, errors = collect(spec)
        print(f"  [{spec.name}] fetched {len(events)} events in {time.monotonic() - t0:.0f}s")

        # One spider may emit several DB sources (venue_<key>): group by event source.
        by_source = defaultdict(list)
        for ev in events:
            by_source[ev.get("source") or spec.name].append(ev)
        if not by_source:
            by_source[spec.name] = []
        # One event per series (≥ 4 sessions, same title + venue) — not for cinema séances.
        # Health checks keep counting sessions (comparable with previous runs).
        sessions = {name: len(evs) for name, evs in by_source.items()}
        for name in list(by_source):
            before = len(by_source[name])
            by_source[name] = collapse_series(by_source[name], name)
            if len(by_source[name]) != before:
                print(f"  [{name}] series: {before} sessions → {len(by_source[name])} events")

        if dry_run:
            for name, evs in by_source.items():
                dry_run_report(name, evs)
            if spec.key and not events:
                problems.append(f"{spec.name}: key source returned 0 events")
            if crashed and not events:
                problems.append(f"{spec.name}: crashed ({errors[-1] if errors else '?'})")
            continue

        from pipelines.ingest import last_successful_found, log_finish, log_start, run_pipeline

        for name, evs in by_source.items():
            log_id = log_start(conn, name, started_at)
            previous = last_successful_found(conn, name)
            stats = {"found": sessions.get(name, len(evs)), "new": 0, "updated": 0, "duplicate": 0, "errors": 0, "error_list": []}
            try:
                if evs:
                    stats = run_pipeline(evs, name, conn=conn)
                    stats["found"] = sessions.get(name, stats.get("found", 0))
            except Exception as e:
                crashed = True
                errors.append(f"ingest {type(e).__name__}: {e}")
                traceback.print_exc()
                try:
                    conn.rollback()
                except Exception:
                    pass
            finally:
                status = log_finish(conn, log_id, name, stats, crashed, errors + stats.get("error_list", []))
            print(f"  [{name}] log status: {status}")
            found = stats.get("found", 0)
            if not crashed and is_known_refusal(spec, found, last_ok.get(name)):
                known.append(f"{name}: 0 events — {spec.blocked}")
                continue
            if spec.key and found == 0:
                problems.append(f"{name}: key source returned 0 events")
            if previous and previous >= DROP_MIN_PREVIOUS and found < (1 - DROP_THRESHOLD) * previous:
                problems.append(f"{name}: dropped from {previous} to {found} events (> {DROP_THRESHOLD:.0%})")
            if stats.get("sessions_dropped", 0) >= SESSIONS_DROP_ALERT:
                problems.append(f"{name}: {stats['sessions_dropped']} shows lost more than half of their sessions (previous ones kept)")
            if crashed and found == 0:
                problems.append(f"{name}: crashed ({errors[-1] if errors else '?'})")

    note_known_blocked(known)
    if conn is not None:
        conn.close()
    return problems


def latest_successes(conn) -> dict:
    """DB source → last run that found events (ingestion_logs, read-only)."""
    with conn.cursor() as cur:
        cur.execute(
            """SELECT source, max(finished_at) FROM ingestion_logs
               WHERE status IN ('success', 'partial') AND events_found > 0 GROUP BY source""")
        rows = cur.fetchall()
    conn.rollback()
    return dict(rows)


def silent_sources(last_ok: dict, specs=None, now=None) -> tuple:
    """Enabled sources without a successful run for SILENT_DAYS days → (problems, known).

    `known`: sources whose site refuses us (SourceSpec.blocked) — listed for the record,
    they do not fail the run. A source never seen in ingestion_logs (new, or its API key is
    not configured yet) is not reported. "venues" writes one log per venue_<key>: only the
    whole spider can be silent (a single venue between two seasons is normal)."""
    now = now or datetime.now(timezone.utc)
    problems, known = [], []
    for spec in SOURCES if specs is None else specs:
        if not spec.enabled:
            continue
        if spec.name == "venues":
            dates = [d for s, d in last_ok.items() if s.startswith("venue_") and d]
            last = max(dates) if dates else None
        else:
            last = last_ok.get(spec.name)
        if last is None or (now - last).total_seconds() <= SILENT_DAYS * 86400:
            continue
        line = f"{spec.name}: no successful run since {last:%Y-%m-%d} ({(now - last).days} days)"
        if spec.blocked:
            known.append(f"{line} — {spec.blocked}")
        else:
            problems.append(line)
    return problems, known


def note_known_blocked(known: list) -> None:
    if not known:
        return
    print("  Known blocked sources (not a failure):")
    for k in known:
        print(f"   - {k}")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("### Known blocked sources\n" + "\n".join(f"- {k}" for k in known) + "\n")


def run_post() -> list:
    """Geocode → link venues → promote → series → dedup → tickets → stale → categories → artists → expire → purge
    (→ Meilisearch if MEILI_SYNC=1). Each step isolated; failures reported."""
    from pipelines.artists_backfill import backfill_artists
    from pipelines.dedup import run_dedup
    from pipelines.facts import show_facts
    from pipelines.ingest import get_db_connection
    from pipelines.maintenance import (
        expire_events,
        mask_stale_events,
        promote_geocoded,
        purge_old_events,
        reclassify_categories,
        reject_collapsed_series,
        show_tickets,
    )
    from pipelines.pairs import propose_pairs
    from pipelines.short_titles import show_short_titles
    from pipelines.venue_links import link_venues
    from utils.geocode import geocode_missing_venues

    problems = []
    conn = get_db_connection()
    steps = [
        ("geocode", lambda: geocode_missing_venues(conn)),
        ("link_venues", lambda: link_venues(conn)),
        ("promote", lambda: promote_geocoded(conn)),
        ("series", lambda: reject_collapsed_series(conn)),
        ("dedup", lambda: run_dedup(conn)),
        ("facts", lambda: show_facts(conn)),  # after dedup too: sessions, price terms, nature
        ("pairs", lambda: propose_pairs(conn)),  # what dedup did not merge: proposed on /admin/controle
        ("titles", lambda: show_short_titles(conn)),
        ("tickets", lambda: show_tickets(conn)),  # after dedup: compares the duplicates of a card
        # after dedup (a fresh duplicate keeps its canonical visible), before expire
        ("stale", lambda: mask_stale_events(conn)),
        ("categories", lambda: reclassify_categories(conn)),
        ("artists", lambda: backfill_artists(conn)),
        ("expire", lambda: expire_events(conn)),
        ("purge", lambda: purge_old_events(conn)),
    ]
    for name, step in steps:
        set_budget(15 * 60)
        try:
            step()
        except Exception as e:
            problems.append(f"post/{name}: {type(e).__name__}: {e}")
            traceback.print_exc()
            try:
                conn.rollback()
            except Exception:
                pass
        finally:
            set_budget(None)
    try:
        silent, known = silent_sources(latest_successes(conn))
        problems += silent
        note_known_blocked(known)
    except Exception as e:
        problems.append(f"post/silent_sources: {type(e).__name__}: {e}")
        traceback.print_exc()
    # The website no longer reads Meilisearch (search is done in Postgres).
    # The sync stays available for a future search backend: MEILI_SYNC=1.
    if os.getenv("MEILI_SYNC") == "1":
        from pipelines.meili import sync
        try:
            sync(conn)
        except Exception as e:
            problems.append(f"post/meili: {type(e).__name__}: {e}")
            traceback.print_exc()
    conn.close()
    return problems


def run_links() -> list:
    """Contrôle des sorties mises en avant, puis état du billet affiché (pipelines/links.py)."""
    from pipelines.ingest import get_db_connection
    from pipelines.links import check_links
    from pipelines.maintenance import show_tickets

    problems = []
    conn = get_db_connection()
    for name, step in (("links", lambda: check_links(conn)), ("tickets", lambda: show_tickets(conn))):
        set_budget(12 * 60)
        try:
            step()
        except Exception as e:
            problems.append(f"links/{name}: {type(e).__name__}: {e}")
            traceback.print_exc()
            conn.rollback()
        finally:
            set_budget(None)
    conn.close()
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description="Paname Club — scraping cron")
    parser.add_argument("--source", help="source name(s), comma-separated")
    parser.add_argument("--group", choices=GROUPS)
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--post", action="store_true", help="geocode + dedup + expiry + Meilisearch sync")
    parser.add_argument("--links", action="store_true", help="check the booking pages of the ~100 events we recommend")
    parser.add_argument("--dry-run", action="store_true", help="fetch + validate only (no DB)")
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args()

    if args.list:
        for s in SOURCES:
            flag = "" if s.enabled else "  [disabled]"
            print(f"{s.name:18} {s.group:10} key={s.key!s:5} env={','.join(s.env) or '-'}{flag}  {s.notes}")
        return 0

    start = datetime.now(timezone.utc)
    print(f"{'=' * 60}\n  Paname Club cron — started {start.isoformat()}\n{'=' * 60}")
    problems = []
    if args.source or args.group or args.all:
        names = [n.strip() for n in args.source.split(",")] if args.source else None
        specs = select(names, None if args.all else args.group)
        problems += run_sources(specs, dry_run=args.dry_run)
    if args.post and not args.dry_run:
        problems += run_post()
    if args.links and not args.dry_run:
        problems += run_links()

    elapsed = (datetime.now(timezone.utc) - start).total_seconds()
    print(f"\n{'=' * 60}\n  Done in {elapsed:.0f}s")
    if problems:
        print("  HEALTH PROBLEMS:")
        for p in problems:
            print(f"   - {p}")
        if os.getenv("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
                f.write("### Scraper health problems\n" + "\n".join(f"- {p}" for p in problems) + "\n")
        return 1
    print("  All healthy.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
