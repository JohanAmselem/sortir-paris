"""État du billet publié par les sources (CAT-001) : jamais un « complet » deviné."""

from datetime import datetime, timezone

import pytest

from pipelines.ingest import INSERT_SQL, TOUCH_SQL, UPDATE_SQL
from spiders.dice import parse_browse
from spiders.eventbrite_paris import apply_detail, event_from_result
from spiders.venues_config import VENUES_BY_KEY
from spiders.venues_structured import parse_jsonld_page
from tests.conftest import load_fixture
from utils.event import make_event
from utils.normalize import ticket_state, ticket_state_from_offers
from utils.series import collapse_series
from validation import validate

NOW = datetime(2026, 10, 7, tzinfo=timezone.utc)  # fixtures fetched on 2026-10-07
SOLD, SALE = "https://schema.org/SoldOut", "http://schema.org/InStock"


@pytest.mark.parametrize("value, expected", [
    (SOLD, "sold_out"), ("SoldOut", "sold_out"), ("https://schema.org/SoldOut/", "sold_out"),
    (SALE, "on_sale"), ("LimitedAvailability", "on_sale"), ("https://schema.org/PreOrder", "on_sale"),
    # Ambigus ou maison : on se tait.
    ("https://schema.org/OutOfStock", "unknown"), ("https://schema.org/Discontinued", "unknown"),
    ("GOOD", "unknown"), ("", "unknown"), (None, "unknown"),
])
def test_one_availability(value, expected):
    assert ticket_state(value) == expected


def test_a_session_is_sold_out_only_when_every_offer_says_so():
    assert ticket_state_from_offers([{"availability": SOLD}, {"availability": SOLD}]) == "sold_out"
    assert ticket_state_from_offers([{"availability": SOLD}, {"availability": SALE}]) == "on_sale"
    assert ticket_state_from_offers([{"availability": SOLD}, {"price": "30"}]) == "unknown"
    assert ticket_state_from_offers({"price": "30"}) == "unknown"
    assert ticket_state_from_offers({"@type": "AggregateOffer", "offers": [{"availability": SOLD}]}) == "sold_out"
    assert ticket_state_from_offers(None) == "unknown"


def test_la_cigale_page_says_sold_out():
    (ev,) = parse_jsonld_page(load_fixture("venue_lacigale_detail.html"), "https://lacigale.fr/evenements/zed/",
                              VENUES_BY_KEY["lacigale"], now=NOW)
    assert ev["ticket_state"] == "sold_out"
    assert validate(ev, now=NOW)[0].ticket_state == "sold_out"


def test_dice_and_eventbrite():
    states = [e["ticket_state"] for e in parse_browse(load_fixture("dice_browse_paris.html"), "concerts")]
    assert states.count("sold_out") == 3 and "on_sale" in states
    result = {"id": "1", "name": "Concert de jazz", "url": "https://www.eventbrite.fr/e/1", "start_date": "2026-12-10",
              "start_time": "20:00", "primary_venue": {"name": "Le Sax", "address": {"postal_code": "75011"}}}
    assert event_from_result(result)["ticket_state"] == "unknown"
    assert event_from_result({**result, "ticket_availability": {"is_sold_out": True}})["ticket_state"] == "sold_out"
    ev = event_from_result(result)
    price = {"price_min": 0, "price_max": 0, "is_free": False, "price_status": "unknown"}
    info = {"price": price, "start": None, "end": None, "cancelled": False, "ticket_state": "sold_out"}
    assert apply_detail(ev, info)["ticket_state"] == "sold_out"


def session(day, state):
    return make_event(source="venue_x", source_id=f"x-{day}", title="Les Misérables", start=f"2026-12-{day:02d}T20:00:00",
                      venue_name="Théâtre du Châtelet", ticket_state=state)


@pytest.mark.parametrize("states, expected", [
    (["sold_out"] * 4, "sold_out"),
    (["sold_out", "sold_out", "sold_out", "on_sale"], "on_sale"),
    (["sold_out", "sold_out", "sold_out", "unknown"], "unknown"),
])
def test_a_run_is_sold_out_only_when_every_night_is(states, expected):
    (run,) = collapse_series([session(10 + i, s) for i, s in enumerate(states)], "venue_x")
    assert run["ticket_state"] == expected


def test_sold_out_in_the_title_and_bad_values():
    ev = make_event(source="x", source_id="1", title="Fakear COMPLET", start="2026-12-10T20:00:00", venue_name="Bataclan")
    assert validate(ev, now=NOW)[0].ticket_state == "sold_out"
    ev = make_event(source="x", source_id="1", title="Fakear", start="2026-12-10T20:00:00", ticket_state="n'importe quoi")
    assert validate(ev, now=NOW)[0].ticket_state == "unknown"


def test_a_silent_reading_never_erases_nor_dates_a_state():
    assert "ticket_state = CASE WHEN %(ticket_state)s <> 'unknown' THEN %(ticket_state)s ELSE ticket_state END" in UPDATE_SQL
    assert "ticket_checked_at = CASE WHEN %(ticket_state)s <> 'unknown' THEN now() ELSE ticket_checked_at END" in UPDATE_SQL
    assert "%(ticket_ids)s" in TOUCH_SQL and "ticket_checked_at" in INSERT_SQL
