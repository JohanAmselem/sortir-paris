"""Contrôle des liens de billetterie (CAT-010) : ne jamais retirer une bonne fiche sur un doute."""

import json
from datetime import datetime, timezone

import pytest

from pipelines.links import judge

START = datetime(2026, 12, 29, 19, 30, tzinfo=timezone.utc)  # mardi 29 décembre, 20 h 30 à Paris


def page(*events):
    return "".join(f'<script type="application/ld+json">{json.dumps({"@type": "Event", "name": "X", **e})}</script>' for e in events)


@pytest.mark.parametrize("status", [None, 0, 401, 403, 429, 500, 503])
def test_a_silent_or_refusing_site_proves_nothing(status):
    assert judge(status, "", START)[0] == "muet"


@pytest.mark.parametrize("status", [404, 410])
def test_a_missing_page_counts(status):
    assert judge(status, "", START)[0] == "absent"


def test_a_normal_page_is_good_and_may_say_sold_out():
    assert judge(200, "<html>Concert</html>", START) == ("ok", "unknown", "")
    sold = page({"startDate": "2026-12-29T20:30:00+01:00", "offers": {"availability": "https://schema.org/SoldOut"}})
    assert judge(200, sold, START) == ("ok", "sold_out", "")


def test_cancelled_or_moved_single_session():
    cancelled = page({"startDate": "2026-12-29T20:30:00+01:00", "eventStatus": "https://schema.org/EventCancelled"})
    assert judge(200, cancelled, START)[0] == "absent"
    assert judge(200, page({"startDate": "2027-03-04T20:30:00+01:00"}), START)[0] == "absent"


def test_lists_and_runs_prove_nothing():
    several = page({"startDate": "2027-03-04T20:30:00+01:00"}, {"startDate": "2027-03-05T20:30:00+01:00"})
    assert judge(200, several, START) == ("ok", "unknown", "")
    run = page({"startDate": "2026-12-01", "endDate": "2027-01-31"})
    assert judge(200, run, START) == ("ok", "unknown", "")
    # Deux séances le même jour : on ne sait pas laquelle est complète.
    twice = page({"startDate": "2026-12-29T17:00:00+01:00", "offers": {"availability": "SoldOut"}}, {"startDate": "2026-12-29T20:30:00+01:00"})
    assert judge(200, twice, START) == ("ok", "unknown", "")
