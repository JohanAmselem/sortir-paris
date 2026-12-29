"""
Ingestion pipeline: validated, idempotent upserts into Postgres.

- One SAVEPOINT per event: a bad row never rolls back its neighbours (AUDIT D5 / C1).
- validation.validate() decides status: active / draft / rejected / cancelled (+ quality_reasons).
- Updates never overwrite good data with NULL (COALESCE); prices only when known.
- Slug conflicts get a short hash suffix instead of silently dropping the event.
- Every upsert sets last_seen_at = now().
- Meilisearch is NOT touched here: one full sync runs at the end (pipelines/meili.py).
- Cross-source dedup runs after all sources (pipelines/dedup.py).
- Artists (event_artists) are written per batch in two statements after the events
  (utils/artists.extract_artists); a failure there never loses the events.
"""

from __future__ import annotations

import json
import os
from collections import defaultdict
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from utils.artists import artist_key, extract_artists
from utils.event import stable_id
from utils.keywords import extract_keywords, keywords_to_search_string
from utils.matching import dedup_title
from utils.normalize import generate_slug
from utils.sessions import sessions_dropped
from validation import decide_status, validate
from pipelines.venues import VenueResolver

BATCH_SIZE = 200
MAX_LOGGED_ERRORS = 50
PLACEHOLDER_MIN_TITLES = 3


def get_db_connection():
    import psycopg2

    url = os.getenv("DATABASE_URL", "")
    if not url:
        raise RuntimeError("DATABASE_URL is not set")
    conn = psycopg2.connect(url, connect_timeout=15, application_name="panameclub-scrapers")
    with conn.cursor() as cur:
        cur.execute("SET TIME ZONE 'UTC'")
        cur.execute("SET statement_timeout = '60s'")
    conn.commit()
    return conn


def drop_placeholder_images(events: List[dict], min_titles: int = PLACEHOLDER_MIN_TITLES) -> int:
    """An image URL shared by ≥ min_titles unrelated events is a placeholder (e.g. the
    InfoConcert 'Muse' picture on 444 concerts) → removed. Returns #events changed."""
    titles_by_image: Dict[str, set] = defaultdict(set)
    for ev in events:
        if ev.get("image_url"):
            titles_by_image[ev["image_url"]].add(dedup_title(ev.get("title")))
    shared = {img for img, titles in titles_by_image.items() if len(titles) >= min_titles}
    changed = 0
    for ev in events:
        if ev.get("image_url") in shared:
            ev["image_url"] = None
            changed += 1
    return changed


class CategoryCache:
    def __init__(self, cur):
        cur.execute("SELECT slug, id FROM categories")
        self.ids = {slug: cid for slug, cid in cur.fetchall()}

    def get(self, slug: Optional[str]) -> Optional[str]:
        return self.ids.get(slug) if slug else None


class SlugRegistry:
    """Event slugs already taken, loaded once per connection (one query instead of one per event)."""

    def __init__(self, cur):
        cur.execute("SELECT slug FROM events")
        self.taken = {row[0] for row in cur.fetchall()}

    def reserve(self, base: str, source: str, source_id: str) -> str:
        slug = base if base not in self.taken else f"{base}-{stable_id(source, source_id)[:6]}"
        if slug in self.taken:
            slug = f"{base}-{stable_id(source, source_id, 'x')[:8]}"
        self.taken.add(slug)
        return slug


def load_existing(cur, source: str) -> Dict[str, str]:
    """source_id → event id for one source (one query)."""
    cur.execute("SELECT source_id, id FROM events WHERE source = %s", (source,))
    return {sid: eid for sid, eid in cur.fetchall()}


# Column → new value expression. Rows are only rewritten when something changed:
# the old unconditional UPDATE rewrote ~25k rows twice a day (dead tuples, WAL,
# autovacuum) and saturated the database while the site was serving (9 Oct 2026).
_UPDATE_SETS = [
    ("title", "%(title)s"),
    ("description", "COALESCE(%(description)s, description)"),
    ("short_desc", "COALESCE(%(short_desc)s, short_desc)"),
    ("image_url", "COALESCE(%(image_url)s, image_url)"),
    ("start_date", "%(start_date)s::timestamptz"),
    ("end_date", """CASE WHEN %(end_date)s::timestamptz IS NOT NULL THEN %(end_date)s::timestamptz
                    WHEN end_date >= %(start_date)s::timestamptz THEN end_date
                    ELSE NULL END"""),
    ("time_known", "%(time_known)s"),
    ("price_min", "CASE WHEN %(price_status)s <> 'unknown' THEN %(price_min)s ELSE price_min END"),
    ("price_max", "CASE WHEN %(price_status)s <> 'unknown' THEN %(price_max)s ELSE price_max END"),
    ("is_free", "CASE WHEN %(price_status)s <> 'unknown' THEN %(is_free)s ELSE is_free END"),
    ("price_status", "CASE WHEN %(price_status)s <> 'unknown' THEN %(price_status)s ELSE price_status END"),
    ("booking_url", "COALESCE(%(booking_url)s, booking_url)"),
    ("source_url", "COALESCE(%(source_url)s, source_url)"),
    ("category_id", "COALESCE(%(category_id)s::uuid, category_id)"),
    ("venue_id", "COALESCE(%(venue_id)s::uuid, venue_id)"),
    ("keywords", "COALESCE(%(keywords)s, keywords)"),
    ("status", "%(status)s"),
    ("quality_score", "%(quality_score)s"),
    ("quality_reasons", "%(quality_reasons)s::jsonb"),
    ("on_sale_at", "COALESCE(%(on_sale_at)s::timestamptz, on_sale_at)"),
    # Une lecture muette garde le dernier état connu ; il perd sa valeur avec l'âge (maintenance.TICKET_MAX_AGE).
    ("ticket_state", "CASE WHEN %(ticket_state)s <> 'unknown' THEN %(ticket_state)s ELSE ticket_state END"),
]

UPDATE_SQL = (
    "UPDATE events SET\n    "
    + ",\n    ".join(f"{c} = {e}" for c, e in _UPDATE_SETS)
    + ",\n    last_seen_at = now(),"
    + "\n    ticket_checked_at = CASE WHEN %(ticket_state)s <> 'unknown' THEN now() ELSE ticket_checked_at END,"
    + "\n    updated_at = now()\nWHERE id = %(id)s\n  AND ("
    + ", ".join(c for c, _ in _UPDATE_SETS)
    + ")\n  IS DISTINCT FROM ("
    + ", ".join(e for _, e in _UPDATE_SETS)
    + ")\n"
)

# Unchanged rows still record that the source listed them today (expiry relies on it),
# at most once every 6 hours: a cheap HOT update (no indexed column changes).
TOUCH_SQL = """
UPDATE events SET last_seen_at = now(),
    ticket_checked_at = CASE WHEN id = ANY(%(ticket_ids)s::uuid[]) THEN now() ELSE ticket_checked_at END
WHERE id = ANY(%(ids)s::uuid[])
  AND (last_seen_at IS NULL OR last_seen_at < now() - interval '6 hours'
       OR (id = ANY(%(ticket_ids)s::uuid[])
           AND (ticket_checked_at IS NULL OR ticket_checked_at < now() - interval '6 hours')))
"""

INSERT_SQL = """
INSERT INTO events (
    title, slug, description, short_desc, image_url,
    start_date, end_date, time_known,
    price_min, price_max, is_free, price_status,
    booking_url, category_id, venue_id, keywords,
    source, source_url, source_id,
    status, quality_score, quality_reasons, on_sale_at, ticket_state, ticket_checked_at, last_seen_at
) VALUES (
    %(title)s, %(slug)s, %(description)s, %(short_desc)s, %(image_url)s,
    %(start_date)s, %(end_date)s, %(time_known)s,
    %(price_min)s, %(price_max)s, %(is_free)s, %(price_status)s,
    %(booking_url)s, %(category_id)s, %(venue_id)s, %(keywords)s,
    %(source)s, %(source_url)s, %(source_id)s,
    %(status)s, %(quality_score)s, %(quality_reasons)s::jsonb, %(on_sale_at)s,
    %(ticket_state)s, CASE WHEN %(ticket_state)s <> 'unknown' THEN now() END, now()
)
ON CONFLICT (slug) DO NOTHING
RETURNING id
"""

# Artists of the batch, matched to their event by (source, source_id) — the ids of new
# rows are not known (execute_batch returns nothing). Replace semantics for updated
# events, without churn: only the rows that disappeared are deleted, and only the rows
# that are new or changed are written (the same artists twice a day write nothing).
ARTISTS_DELETE_SQL = """
DELETE FROM event_artists ea
WHERE ea.event_id = ANY(%(ids)s::uuid[])
  AND (ea.event_id, ea.artist_key) NOT IN (
      SELECT k.event_id, k.artist_key
      FROM unnest(%(keep_ids)s::uuid[], %(keep_keys)s::text[]) AS k(event_id, artist_key))
"""

ARTISTS_UPSERT_SQL = """
INSERT INTO event_artists (event_id, artist_key, name, origin)
SELECT e.id, d.artist_key, d.name, d.origin
FROM unnest(%(sources)s::text[], %(source_ids)s::text[], %(keys)s::text[], %(names)s::text[],
            %(origins)s::text[]) AS d(source, source_id, artist_key, name, origin)
JOIN events e ON e.source = d.source AND e.source_id = d.source_id
ON CONFLICT (event_id, artist_key) DO UPDATE SET name = EXCLUDED.name, origin = EXCLUDED.origin
WHERE (event_artists.name, event_artists.origin) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.origin)
"""


def artists_params(planned: List[dict]) -> Optional[Tuple[dict, dict]]:
    """Planned rows (params with "artists" = [(name, origin)]) → (delete params, upsert params).
    Updated rows ("id" known) get replace semantics; new rows only get inserts."""
    ids, keep_ids, keep_keys = [], [], []
    up = {"sources": [], "source_ids": [], "keys": [], "names": [], "origins": []}
    seen = set()
    for p in planned:
        eid = p.get("id")
        if eid == "pending":
            continue
        if eid:
            ids.append(eid)
        for name, origin in p.get("artists") or []:
            key = artist_key(name)
            if not key or (p["source"], p["source_id"], key) in seen:
                continue
            seen.add((p["source"], p["source_id"], key))
            if eid:
                keep_ids.append(eid)
                keep_keys.append(key)
            up["sources"].append(p["source"])
            up["source_ids"].append(p["source_id"])
            up["keys"].append(key)
            up["names"].append(name[:120])
            up["origins"].append(origin)
    if not ids and not up["keys"]:
        return None
    return {"ids": ids, "keep_ids": keep_ids, "keep_keys": keep_keys}, up


# Faits lus par la source sur sa propre ligne (event_facts, sql/0018) : séances, sens du prix, entrée.
FACTS_READ_SQL = """
SELECT e.source, e.source_id, f.sessions FROM event_facts f JOIN events e ON e.id = f.event_id
WHERE e.source = ANY(%(sources)s::text[]) AND e.source_id = ANY(%(source_ids)s::text[]) AND f.days_known = 'all'
"""

FACTS_UPSERT_SQL = """
INSERT INTO event_facts (event_id, days_known, sessions, session_minutes, price_from, price_group, price_condition, entry_mode, read_at)
SELECT e.id, %(days_known)s, %(sessions)s::timestamptz[], %(session_minutes)s, %(price_from)s, %(price_group)s,
       %(price_condition)s, %(entry_mode)s, now()
FROM events e WHERE e.source = %(source)s AND e.source_id = %(source_id)s
ON CONFLICT (event_id) DO UPDATE SET days_known = EXCLUDED.days_known, sessions = EXCLUDED.sessions,
    session_minutes = EXCLUDED.session_minutes, price_from = EXCLUDED.price_from, price_group = EXCLUDED.price_group,
    price_condition = EXCLUDED.price_condition, entry_mode = EXCLUDED.entry_mode, read_at = now()
"""


def _write_facts(cur, planned: List[dict], stats: dict) -> None:
    """Séances et sens du prix du lot. Si une source perd plus de la moitié de ses séances à venir,
    l'ancienne liste reste (elle s'éteint seule en quelques jours) et la collecte le signale."""
    rows = [p for p in planned if p.get("id") != "pending" and "days_known" in p]
    if not rows:
        return
    cur.execute("SAVEPOINT facts")
    try:
        cur.execute(FACTS_READ_SQL, {"sources": sorted({p["source"] for p in rows}), "source_ids": [p["source_id"] for p in rows]})
        before = {(s, sid): sessions for s, sid, sessions in cur.fetchall()}
        kept = [p for p in rows if sessions_dropped(before.get((p["source"], p["source_id"])), p["sessions"])]
        if kept:
            stats["sessions_dropped"] = stats.get("sessions_dropped", 0) + len(kept)
        _exec_many(cur, FACTS_UPSERT_SQL, [p for p in rows if p not in kept])
        cur.execute("RELEASE SAVEPOINT facts")
    except Exception as e:
        cur.execute("ROLLBACK TO SAVEPOINT facts")
        stats["errors"] += 1
        if len(stats["error_list"]) < MAX_LOGGED_ERRORS:
            stats["error_list"].append(f"event_facts: {str(e)[:200]}")
        print(f"  Error writing event_facts: {e}")


def _write_artists(cur, planned: List[dict], stats: dict) -> None:
    """Two statements per batch, in their own savepoint (the events are already written)."""
    prepared = artists_params(planned)
    if not prepared:
        return
    delete_p, upsert_p = prepared
    cur.execute("SAVEPOINT artists")
    try:
        if delete_p["ids"]:
            cur.execute(ARTISTS_DELETE_SQL, delete_p)
        if upsert_p["keys"]:
            cur.execute(ARTISTS_UPSERT_SQL, upsert_p)
        cur.execute("RELEASE SAVEPOINT artists")
    except Exception as e:
        cur.execute("ROLLBACK TO SAVEPOINT artists")
        stats["errors"] += 1
        if len(stats["error_list"]) < MAX_LOGGED_ERRORS:
            stats["error_list"].append(f"event_artists: {str(e)[:200]}")
        print(f"  Error writing event_artists: {e}")


# Hard reasons that mean "not worth a new row" (existing rows are still updated).
# Out-of-zone / online / junk rows are not stored at all (they used to be inserted as
# "rejected", which bloated the table with thousands of useless rows).
SKIP_INSERT = {"no_title", "no_start_date", "ended", "too_far_ahead", "out_of_zone", "online", "junk_title",
               "placeholder_venue", "contest", "editorial_article"}
UNSTORABLE = {"no_title", "no_start_date"}


def plan_event(cur, raw: dict, ctx: "IngestContext"):
    """Validate one event and decide what to write.

    Returns (action, kind, params): action in new/updated/rejected/skipped,
    kind in "insert" / "update" / None. Only venue creation/enrichment may hit
    the database here (rare: venues are resolved from an in-memory index).
    """
    ev, hard, soft, score = validate(raw)
    if ev is None or set(hard) & UNSTORABLE:
        return "rejected", None, None

    existing_id = ctx.existing.get(ev.source_id)
    if not existing_id and set(hard) & SKIP_INSERT:
        return "skipped", None, None  # e.g. already ended: not worth a row (and no venue creation)

    # the venue is resolved from the validated fields (zip as 5 digits, "THEATRE X" → "Theatre X"
    # for venues created from now on; existing venues are never renamed)
    venue_raw = dict(raw, venue_name=ev.venue_name, venue_zip=ev.venue_zip) if ev.venue_name else raw
    venue_id, geocoded = ctx.venues.resolve(cur, venue_raw) if ev.venue_name else (None, False)
    ev, hard, soft, score = validate(raw, venue_geocoded=geocoded)
    status = decide_status(hard, score)
    if hard and set(hard) <= {"ended"}:
        status = "expired"

    params = {
        "title": ev.title,
        "description": ev.description,
        "short_desc": ev.short_desc,
        "image_url": ev.image_url,
        "start_date": ev.start_date,
        "end_date": ev.end_date if (ev.end_date is None or ev.end_date >= ev.start_date) else None,
        "time_known": ev.time_known,
        "price_min": min(ev.price_min, ev.price_max) if ev.price_max else ev.price_min,
        "price_max": max(ev.price_min, ev.price_max),
        "is_free": ev.is_free and ev.price_max == 0,
        "price_status": ev.price_status,
        "booking_url": ev.booking_url,
        "source_url": ev.source_url,
        "category_id": ctx.categories.get(ev.category_slug),
        "venue_id": venue_id,
        "keywords": keywords_to_search_string(
            extract_keywords(ev.title, ev.description, ev.short_desc, ev.category_slug,
                             ev.venue_name, is_free=ev.price_status == "free",
                             tags=getattr(ev, "tags_raw", None))
        ) or None,
        "source": ev.source,
        "source_id": ev.source_id,
        "status": status,
        "quality_score": score,
        "quality_reasons": json.dumps(hard + soft),
        "on_sale_at": ev.on_sale_at,
        "ticket_state": ev.ticket_state,
        # not columns of events: written to event_facts after the batch (see _write_facts)
        "days_known": ev.days_known,
        "sessions": [s.isoformat() for s in ev.sessions] or None,
        "session_minutes": ev.session_minutes,
        "price_from": ev.price_from,
        "price_group": ev.price_group,
        "price_condition": ev.price_condition,
        "entry_mode": ev.entry_mode,
        # not a column: written to event_artists after the batch (see _write_artists)
        "artists": extract_artists(ev.title, ev.category_slug, ev.artists, ev.venue_name),
    }
    if params["price_status"] == "free":
        params["price_min"] = params["price_max"] = 0

    if existing_id:
        params["id"] = existing_id
        return "updated", "update", params

    base = ev.slug or generate_slug(ev.title, ev.start_date.isoformat())
    params["slug"] = ctx.slugs.reserve(base, ev.source, ev.source_id)
    ctx.existing[ev.source_id] = "pending"  # same source_id twice in one run → second is an update no-op
    return ("new" if status != "rejected" else "rejected"), "insert", params


class IngestContext:
    def __init__(self, cur, source: str):
        self.categories = CategoryCache(cur)
        self.slugs = SlugRegistry(cur)
        self.existing = load_existing(cur, source)
        self.venues = VenueResolver(cur)


def _exec_many(cur, sql: str, rows: List[dict], page_size: int = BATCH_SIZE) -> None:
    """Send many statements per round trip (execute_batch) when the driver supports it."""
    if not rows:
        return
    if hasattr(cur, "mogrify"):
        from psycopg2.extras import execute_batch

        execute_batch(cur, sql, rows, page_size=page_size)
    else:  # test doubles
        for r in rows:
            cur.execute(sql, r)


def _flush(cur, pending: List[tuple], stats: dict, slugs: SlugRegistry) -> None:
    """Write a batch of planned rows. One savepoint for the batch; if anything fails,
    replay row by row (each in its own savepoint) so one bad row never blocks the others."""
    if not pending:
        return
    inserts = [p for _, kind, p, _ in pending if kind == "insert"]
    updates = [p for _, kind, p, _ in pending if kind == "update" and p["id"] != "pending"]
    cur.execute("SAVEPOINT batch")
    try:
        _exec_many(cur, UPDATE_SQL, updates)
        if updates:
            cur.execute(TOUCH_SQL, {"ids": [p["id"] for p in updates],
                                    "ticket_ids": [p["id"] for p in updates if p["ticket_state"] != "unknown"]})
        _exec_many(cur, INSERT_SQL, inserts)
        cur.execute("RELEASE SAVEPOINT batch")
        for action, kind, p, _ in pending:
            if kind == "update" and p["id"] == "pending":
                continue
            stats[action] += 1
        _write_artists(cur, updates + inserts, stats)
        _write_facts(cur, updates + inserts, stats)
        return
    except Exception:
        cur.execute("ROLLBACK TO SAVEPOINT batch")

    for action, kind, p, raw in pending:
        if kind == "update" and p["id"] == "pending":
            continue
        cur.execute("SAVEPOINT ev")
        try:
            if kind == "update":
                cur.execute(UPDATE_SQL, p)
            else:
                cur.execute(INSERT_SQL, p)
                if not cur.fetchone():  # lost a slug race (parallel job) → hashed slug
                    p["slug"] = slugs.reserve(f"{p['slug']}-{stable_id(p['source'], p['source_id'], 'y')[:4]}",
                                              p["source"], p["source_id"])
                    cur.execute(INSERT_SQL, p)
                    if not cur.fetchone():
                        raise RuntimeError("slug conflict")
            cur.execute("RELEASE SAVEPOINT ev")
            stats[action] += 1
        except Exception as e:
            cur.execute("ROLLBACK TO SAVEPOINT ev")
            stats["errors"] += 1
            if len(stats["error_list"]) < MAX_LOGGED_ERRORS:
                stats["error_list"].append(f"{(raw.get('title') or '?')[:80]}: {str(e)[:200]}")
            if stats["errors"] <= 5:
                print(f"  Error processing '{raw.get('title', '?')}': {e}")
    # rows that failed above are simply not matched by the (source, source_id) join
    _write_artists(cur, [p for _, kind, p, _ in pending if not (kind == "update" and p["id"] == "pending")],
                   stats)
    _write_facts(cur, [p for _, kind, p, _ in pending if not (kind == "update" and p["id"] == "pending")], stats)


def run_pipeline(events: List[dict], source_name: str, conn=None) -> dict:
    """Ingest a batch of events for one source. Returns stats (never raises per event).

    Reads are done once up front (existing ids, slugs, venues, categories) and
    writes are grouped BATCH_SIZE at a time: a few round trips per batch instead
    of ~7 per event (the GitHub runners are far from the database).
    """
    print(f"\n{'=' * 50}\nIngesting {len(events)} events from {source_name}\n{'=' * 50}")
    stats = {"found": len(events), "new": 0, "updated": 0, "duplicate": 0,
             "rejected": 0, "skipped": 0, "errors": 0, "error_list": []}
    if not events:
        return stats

    n_placeholder = drop_placeholder_images(events)
    if n_placeholder:
        print(f"  dropped placeholder images on {n_placeholder} events")

    own_conn = conn is None
    if own_conn:
        conn = get_db_connection()
    # psycopg2 refuses to change autocommit while a transaction is open (the
    # caller may just have run a SELECT): only switch when needed.
    if conn.autocommit:
        conn.autocommit = False
    cur = conn.cursor()
    sources = {e.get("source") for e in events if e.get("source")}
    ctx = IngestContext(cur, sources.pop() if len(sources) == 1 else source_name)

    pending: List[tuple] = []
    for i, raw in enumerate(events):
        # No per-event savepoint (2 round trips each): planning is in memory and the
        # rare venue writes guard themselves (pipelines.venues._guarded).
        try:
            action, kind, params = plan_event(cur, raw, ctx)
            ctx.venues.saved()
        except Exception as e:
            ctx.venues.saved()  # a venue created before the failure is committed with the batch
            stats["errors"] += 1
            if len(stats["error_list"]) < MAX_LOGGED_ERRORS:
                stats["error_list"].append(f"{(raw.get('title') or '?')[:80]}: {str(e)[:200]}")
            if stats["errors"] <= 5:
                print(f"  Error processing '{raw.get('title', '?')}': {e}")
            continue
        if kind is None:
            stats[action] += 1
        else:
            pending.append((action, kind, params, raw))
        if len(pending) >= BATCH_SIZE:
            _flush(cur, pending, stats, ctx.slugs)
            pending = []
            conn.commit()
            print(f"  Progress: {i + 1}/{len(events)}", flush=True)

    _flush(cur, pending, stats, ctx.slugs)
    conn.commit()
    cur.close()
    if own_conn:
        conn.close()
    print(f"Results: { {k: v for k, v in stats.items() if k != 'error_list'} }")
    return stats


def log_start(conn, source: str, started_at: Optional[datetime] = None) -> Optional[str]:
    """Insert a 'running' row with the REAL start time of the source run.

    A run killed by the CI timeout never reaches log_finish: its row stays 'running'
    forever. Any 'running' row of this source older than 2 hours is closed as failed."""
    with conn.cursor() as cur:
        cur.execute(
            """UPDATE ingestion_logs SET status = 'failed', finished_at = now(),
                   errors = '["interrupted: the run was killed before it finished"]'::jsonb
               WHERE source = %s AND status = 'running' AND started_at < now() - interval '2 hours'""",
            (source,),
        )
        cur.execute(
            """INSERT INTO ingestion_logs (source, started_at, status)
               VALUES (%s, COALESCE(%s, now()), 'running') RETURNING id""",
            (source, started_at),
        )
        row = cur.fetchone()
    conn.commit()
    return row[0] if row else None


def compute_status(stats: dict, crashed: bool) -> str:
    """'failed' when nothing was found or nothing could be stored (AUDIT D5)."""
    if stats.get("found", 0) == 0 or stats.get("new", 0) + stats.get("updated", 0) == 0:
        return "failed"
    if crashed or stats.get("errors", 0):
        return "partial"
    return "success"


def log_finish(conn, log_id: Optional[str], source: str, stats: dict, crashed: bool, errors: List[str]) -> str:
    status = compute_status(stats, crashed)
    payload = json.dumps([e[:300] for e in errors][:MAX_LOGGED_ERRORS])
    with conn.cursor() as cur:
        if log_id:
            cur.execute(
                """UPDATE ingestion_logs SET finished_at = now(), status = %s, events_found = %s,
                       events_new = %s, events_updated = %s, events_duped = %s, errors = %s::jsonb
                   WHERE id = %s""",
                (status, stats.get("found", 0), stats.get("new", 0), stats.get("updated", 0),
                 stats.get("duplicate", 0), payload, log_id),
            )
        else:
            cur.execute(
                """INSERT INTO ingestion_logs (source, started_at, finished_at, status, events_found,
                       events_new, events_updated, events_duped, errors)
                   VALUES (%s, now(), now(), %s, %s, %s, %s, %s, %s::jsonb)""",
                (source, status, stats.get("found", 0), stats.get("new", 0), stats.get("updated", 0),
                 stats.get("duplicate", 0), payload),
            )
    conn.commit()
    return status


def last_successful_found(conn, source: str) -> Optional[int]:
    with conn.cursor() as cur:
        cur.execute(
            """SELECT events_found FROM ingestion_logs
               WHERE source = %s AND status IN ('success', 'partial') AND finished_at IS NOT NULL
               ORDER BY started_at DESC LIMIT 1""",
            (source,),
        )
        row = cur.fetchone()
    conn.rollback()  # read-only: close the implicit transaction
    return row[0] if row else None
