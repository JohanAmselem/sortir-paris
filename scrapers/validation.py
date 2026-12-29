"""
Data contract + quality gate between spiders and the database.

validate(event) -> (event_in, hard_reasons, soft_reasons, score)

- hard reasons  → the event is never published (status 'rejected', or 'cancelled')
- soft reasons  → score penalties; published ('active') iff no hard reason and score ≥ 50
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple

from pydantic import BaseModel, Field, field_validator

from utils.normalize import (
    SERVICE_DEPARTMENTS,
    TICKET_STATES,
    VALID_CATEGORIES,
    detect_category,
    far_from_zone,
    humour_state,
    in_service_zone,
    is_placeholder_venue,
    normalize_zip,
    price_from_text,
    smart_title_case_safe,
    title_category_override,
)
from utils.images import hd_image_url
from utils.sessions import DAYS_KNOWN
from utils.descriptions import clean_description, clean_short_desc
from utils.titles import (
    EDITORIAL_SOURCES,
    clean_display_title,
    is_contest,
    is_editorial_article,
    strip_date_affixes,
    title_flags,
    venue_display_name,
)

PUBLISH_THRESHOLD = 50
MAX_PRICE_CENTIMES = 50_000  # 500 €
MAX_AHEAD = timedelta(days=548)  # ~18 months
MAX_SPAN = timedelta(days=400)

SOFT_PENALTIES = {
    "no_image": 20,
    "short_description": 15,
    "time_unknown": 10,
    "price_unknown": 10,
    "venue_not_geocoded": 15,
    "no_category": 10,
    "no_venue": 15,
    "category_doubt": 0,  # concert ou humour ? La source ne tranche pas (CAT-006), relu à la main
    "sold_out": 0,  # information only ("COMPLET" removed from the title)
    # Administrative / professional sessions (mairie, permanence, job dating…): ranked
    # lower, never hidden on their own. Scored here once instead of in every web query.
    "institutional": 15,
}

# Same list as the web used to match at query time (apps/web lib/events/taxonomy.ts).
_INSTITUTIONAL_RE = re.compile(
    r"\b(mairie|forum (?:des )?seniors?|permanence|m[ée]tiers de la ville|conversation (?:en |anglaise|espagnol)|"
    r"caf[ée] (?:linguistique|des langues)|r[ée]union (?:publique|d'information)|job ?dating|recrutement|"
    r"conseil (?:de quartier|municipal|d'arrondissement)|atelier num[ée]rique|aide aux devoirs|soutien scolaire|"
    r"d[ée]marches|assembl[ée]e g[ée]n[ée]rale|webinaire|networking|salon de l'emploi)\b",
    re.I,
)

# Hard reasons (also listed in pipelines/maintenance.PROMOTE_SQL).
HARD_REASONS = (
    "no_title", "junk_title", "no_start_date", "ended", "too_far_ahead", "end_before_start",
    "span_too_long", "price_outlier", "price_inconsistent", "free_with_price", "out_of_zone",
    "online", "cancelled", "placeholder_venue",
    # lot D (23/11/2026) : « Gagnez des places… », « On a vu, on a aimé… »
    "contest", "editorial_article",
)

_JUNK_TITLE_RE = re.compile(
    r"^(untitled|sans titre|test|tbd|tba|null|none|undefined|evenement|événement|event|"
    r"concert|spectacle|exposition|soirée|soiree|séance|seance|[\W\d_]+)$",
    re.I,
)


class EventIn(BaseModel):
    """The spider → ingest contract (see utils/event.py:make_event)."""

    source: str
    source_id: str
    title: str = ""
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    time_known: bool = True
    description: Optional[str] = None
    short_desc: Optional[str] = None
    image_url: Optional[str] = None
    price_min: int = 0
    price_max: int = 0
    is_free: bool = False
    price_status: str = "unknown"
    booking_url: Optional[str] = None
    source_url: Optional[str] = None
    venue_name: Optional[str] = None
    venue_address: Optional[str] = None
    venue_city: Optional[str] = None
    venue_zip: Optional[str] = None
    venue_lat: Optional[float] = None
    venue_lng: Optional[float] = None
    venue_website: Optional[str] = None
    category_slug: Optional[str] = None
    tags_raw: List[str] = Field(default_factory=list)
    slug: str = ""
    event_status: str = "scheduled"
    is_online: bool = False
    artists: List[str] = Field(default_factory=list)
    on_sale_at: Optional[datetime] = None
    ticket_state: str = "unknown"
    days_known: str = "unknown"
    sessions: List[datetime] = Field(default_factory=list)
    session_minutes: Optional[int] = None
    price_from: bool = False
    price_group: bool = False
    price_condition: Optional[str] = None
    entry_mode: Optional[str] = None

    @field_validator("price_min", "price_max", mode="before")
    @classmethod
    def _int_price(cls, v):
        if v is None or v == "":
            return 0
        return int(round(float(v)))

    @field_validator("price_status", mode="before")
    @classmethod
    def _price_status(cls, v):
        return v if v in ("free", "paid", "unknown") else "unknown"

    @field_validator("ticket_state", mode="before")
    @classmethod
    def _ticket_state(cls, v):
        return v if v in TICKET_STATES else "unknown"

    @field_validator("days_known", mode="before")
    @classmethod
    def _days_known(cls, v):
        return v if v in DAYS_KNOWN else "unknown"

    @field_validator("start_date", "end_date", "on_sale_at", mode="after")
    @classmethod
    def _aware(cls, v):
        if v is not None and v.tzinfo is None:
            # Contract violation: naive → Paris local (never UTC)
            from utils.dates import to_utc_paris

            return to_utc_paris(v)
        return v

    @field_validator("image_url", mode="after")
    @classmethod
    def _hd_image(cls, v):
        return hd_image_url(v)  # même règle que make_event, pour les spiders qui la contournent

    @field_validator("venue_zip", mode="before")
    @classmethod
    def _zip(cls, v):
        return normalize_zip(v)  # 5 digits or None ("à venir", "75 018" → "75018")

    @field_validator("tags_raw", "artists", mode="before")
    @classmethod
    def _tags(cls, v):
        return [str(x) for x in (v or []) if x]


def _clean_title(ev: "EventIn") -> bool:
    """Display title clean-up. Returns True when the title said "complet"/"sold out".

    - "ANNULÉ - X" / "X (reporté)" → event_status cancelled, marker removed
    - "COMPLET" / "sold out" → removed (soft reason sold_out + tag "complet")
    - date prefixes/suffixes ("09.OCT | PARIS | X", "X – 09/10/2026 - 17:30") removed
    - mostly upper-case titles → smart title case (acronyms kept)
    - then (lot D) utils.titles.clean_display_title: Ticketmaster « Prestation X » → « X »,
      sortiraparis « X en concert à … » → « X », redundant venue suffix « Peet - l'Olympia »
      → « Peet », « X au <lieu> en décembre 2026 » → « X ». Applied AFTER the title case, so « KALIKA - L'Olympia » stays « KALIKA »."""
    title, cancelled, sold_out = title_flags(ev.title)
    title = strip_date_affixes(title)
    title = smart_title_case_safe(title) or title
    ev.title = clean_display_title(title, source=ev.source, venue_names=[ev.venue_name]) or title
    if cancelled:
        ev.event_status = "cancelled"
    return sold_out


def _local_midnight_unknown(ev: "EventIn") -> None:
    """A start at exactly 00:00 or 23:59 Paris time is a "no time given" default."""
    if ev.start_date is None or not ev.time_known:
        return
    from utils.dates import PARIS

    local = ev.start_date.astimezone(PARIS)
    if (local.hour, local.minute) in ((0, 0), (23, 59)) and local.second == 0:
        ev.time_known = False


def _single_day_timed(ev: "EventIn") -> bool:
    if ev.start_date is None or not ev.time_known:
        return False
    end = ev.end_date or ev.start_date
    return timedelta(0) <= end - ev.start_date <= timedelta(hours=5)


def _fix_category(ev: "EventIn") -> None:
    """Title-driven corrections of the source category (see utils.normalize):
    "Atelier …" listed as an exhibition → ateliers, "Blind test" listed as a concert →
    soirees; a 2-hour evening slot listed as an exhibition is a talk/workshop/visit when
    its title or description says so."""
    over = title_category_override(ev.title, ev.category_slug)
    if over:
        ev.category_slug = over
        return
    if ev.category_slug == "concerts" and humour_state(ev.title, ev.description or ev.short_desc, ev.tags_raw) == "yes":
        ev.category_slug = "spectacles"  # l'humoriste de La Cigale n'est pas un concert (CAT-006)
        return
    if ev.category_slug == "expos" and _single_day_timed(ev):
        alt = detect_category(None, ev.title, ev.description)
        if alt in ("conferences", "ateliers", "visites", "soirees", "sport"):
            ev.category_slug = alt


def _score(soft: List[str]) -> int:
    return max(0, 100 - sum(SOFT_PENALTIES.get(r, 5) for r in soft))


def validate(
    event: dict,
    *,
    now: Optional[datetime] = None,
    venue_geocoded: Optional[bool] = None,
) -> Tuple[Optional[EventIn], List[str], List[str], int]:
    """Validate a spider event dict.

    venue_geocoded: pass the DB knowledge (venue has lat/lng); defaults to the
    presence of coordinates on the event itself.
    """
    now = now or datetime.now(timezone.utc)
    hard: List[str] = []
    soft: List[str] = []
    try:
        ev = EventIn.model_validate({k: v for k, v in event.items() if k in EventIn.model_fields})
    except Exception as e:  # malformed dict: reject, never crash the pipeline
        return None, [f"invalid:{type(e).__name__}"], [], 0

    sold_out = _clean_title(ev)
    _local_midnight_unknown(ev)
    if ev.venue_name:
        ev.venue_name = smart_title_case_safe(venue_display_name(ev.venue_name))
    if ev.description or ev.short_desc:
        described = clean_description(ev.description)  # licences, « Achat limité à … »
        ev.short_desc = clean_short_desc(ev.short_desc, ev.description, described)
        ev.description = described
        if ev.price_status == "unknown" and not ev.price_max:
            for k, v in price_from_text(ev.description).items():
                setattr(ev, k, v)

    title = (ev.title or "").strip()
    if not title:
        hard.append("no_title")
    elif len(title) < 3 or _JUNK_TITLE_RE.match(title):
        hard.append("junk_title")
    if is_contest(title):
        hard.append("contest")  # jeu concours, pas une sortie
    if ev.source in EDITORIAL_SOURCES and is_editorial_article(title):
        hard.append("editorial_article")  # critique / sélection : jamais une fiche

    if ev.start_date is None:
        hard.append("no_start_date")
    else:
        end_or_start = ev.end_date or (ev.start_date + timedelta(hours=3))
        if end_or_start < now - timedelta(hours=6):
            hard.append("ended")
        if ev.start_date > now + MAX_AHEAD:
            hard.append("too_far_ahead")
        if ev.end_date is not None:
            if ev.end_date < ev.start_date:
                hard.append("end_before_start")
            elif ev.end_date - ev.start_date > MAX_SPAN:
                hard.append("span_too_long")

    if ev.price_status == "paid" and ev.price_min == 0:
        # « 0 à 22 € » : on ne sait pas ce que paiera la personne (CAT-004).
        ev.price_status, ev.price_max = "unknown", 0

    if ev.price_max > MAX_PRICE_CENTIMES or ev.price_min > MAX_PRICE_CENTIMES:
        hard.append("price_outlier")
    if ev.price_min < 0 or (ev.price_max and ev.price_min > ev.price_max):
        hard.append("price_inconsistent")
    if ev.is_free and (ev.price_min > 0 or ev.price_max > 0):
        hard.append("free_with_price")

    # Geography: Paris + petite couronne (75, 92, 93, 94)
    if ev.venue_lat is not None and ev.venue_lng is not None and not in_service_zone(ev.venue_lat, ev.venue_lng):
        hard.append("out_of_zone")
    if ev.venue_zip and ev.venue_zip[:2] not in SERVICE_DEPARTMENTS:
        hard.append("out_of_zone")
    if ev.venue_name and far_from_zone(ev.venue_name, ev.venue_address, ev.venue_city):
        hard.append("out_of_zone")  # "Auditorium de la Grotte Cosquer, Marseille"
    if ev.venue_name and is_placeholder_venue(ev.venue_name, ev.venue_address):
        hard.append("placeholder_venue")  # "Adresse communiquée à l'inscription"
    if ev.is_online:
        hard.append("online")
    if ev.event_status == "cancelled":
        hard.append("cancelled")

    _fix_category(ev)
    if ev.category_slug is not None and ev.category_slug not in VALID_CATEGORIES:
        ev.category_slug = None
    hard = list(dict.fromkeys(hard))

    # Soft penalties
    if not ev.image_url:
        soft.append("no_image")
    if not ev.description or len(ev.description) < 80:
        soft.append("short_description")
    if not ev.time_known:
        soft.append("time_unknown")
    if ev.price_status == "unknown":
        soft.append("price_unknown")
    if not ev.venue_name:
        soft.append("no_venue")
    geocoded = venue_geocoded if venue_geocoded is not None else (
        ev.venue_lat is not None and ev.venue_lng is not None
    )
    if ev.venue_name and not geocoded:
        soft.append("venue_not_geocoded")
    if ev.category_slug is None:
        soft.append("no_category")
    if ev.category_slug == "concerts" and humour_state(ev.title, ev.description or ev.short_desc, ev.tags_raw) == "doubt":
        soft.append("category_doubt")
    if _INSTITUTIONAL_RE.search(ev.title or ""):
        soft.append("institutional")
    if sold_out:
        ev.ticket_state = "sold_out"  # « COMPLET » écrit dans le titre par la source
        soft.append("sold_out")
        if "complet" not in ev.tags_raw:
            ev.tags_raw.append("complet")

    return ev, hard, soft, _score(soft)


def decide_status(hard: List[str], score: int) -> str:
    if "cancelled" in hard:
        return "cancelled"
    if hard:
        return "rejected"
    return "active" if score >= PUBLISH_THRESHOLD else "draft"
