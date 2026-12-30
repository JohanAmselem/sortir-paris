"""TEC-004 : un site qui nous refuse depuis longtemps ne met plus l'import en échec ; une vraie panne, toujours."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import cron
import pipelines.ingest as ingest
from sources import BY_NAME, SourceSpec

NOW = datetime.now(timezone.utc)
OLD, YESTERDAY = NOW - timedelta(days=77), NOW - timedelta(days=1)
REFUSED = "HTTP 403 since 2026-10-15"


class FakeConn:
    def close(self): ...
    def rollback(self): ...


@pytest.fixture
def run(monkeypatch, tmp_path):
    """run(source=(events, previous, last_ok, blocked, crash)) → (problems, résumé GitHub)."""
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    monkeypatch.setattr(ingest, "get_db_connection", FakeConn)
    monkeypatch.setattr(ingest, "log_start", lambda *a: "id")
    monkeypatch.setattr(ingest, "log_finish", lambda *a: "ok")
    monkeypatch.setattr(ingest, "run_pipeline", lambda evs, name, conn=None: {"found": len(evs), "new": len(evs)})

    def go(**cases):
        monkeypatch.setattr(ingest, "last_successful_found", lambda conn, name: cases[name][1])
        monkeypatch.setattr(cron, "latest_successes", lambda conn: {n: c[2] for n, c in cases.items() if c[2]})

        def collect(spec):
            n, crash = cases[spec.name][0], cases[spec.name][4]
            return [{"source": spec.name, "title": f"t{i}"} for i in range(n)], crash, ["ValueError: x"] if crash else []

        monkeypatch.setattr(cron, "collect", collect)
        monkeypatch.setattr(cron, "collapse_series", lambda evs, name: evs)
        problems = cron.run_sources([SourceSpec(n, "media", "x", blocked=c[3]) for n, c in cases.items()])
        return problems, summary.read_text() if summary.exists() else ""

    return go


def test_long_refusal_is_listed_and_does_not_fail(run):
    problems, summary = run(offi=(0, 5278, OLD, REFUSED, False), theatreonline=(2200, 2210, YESTERDAY, "", False))
    assert problems == []
    assert f"offi: 0 events — {REFUSED}" in summary


def test_a_real_breakdown_still_fails_next_to_a_refusal(run):
    problems, _ = run(offi=(0, 5278, OLD, REFUSED, False), cinematheque=(0, 266, OLD, "", False))
    assert problems == ["cinematheque: dropped from 266 to 0 events (> 60%)"]


@pytest.mark.parametrize("found,last_ok,crash,expected", [
    (0, YESTERDAY, False, "dropped from 5278 to 0"),  # le site répondait hier : nouvelle panne
    (300, OLD, False, "dropped from 5278 to 300"),  # il répond de nouveau, mais mal
    (0, OLD, True, "crashed"),  # notre lecteur plante : ce n'est pas un refus
])
def test_blocked_never_hides_a_fresh_breakdown(run, found, last_ok, crash, expected):
    problems, _ = run(offi=(found, 5278, last_ok, REFUSED, crash))
    assert any(expected in p for p in problems)


def test_only_offi_is_known_to_refuse_us():
    assert [s.name for s in BY_NAME.values() if s.enabled and s.blocked] == ["offi"]
