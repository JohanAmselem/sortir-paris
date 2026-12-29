"""Titres courts des listes et du partage (CAT-007, 29/12/2026). Le titre d'origine reste dans la fiche.

- soften : adoucit les passages criés, plusieurs mots en capitales de suite (« HOMMAGE À ROSTROPOVITCH »),
  sauf sigles et noms d'artistes officiels. Règle simple, appliquée telle quelle.
- cut : raccourcit une phrase de plus de 90 caractères en coupant là où le titre se coupe déjà. C'est une
  proposition : elle est relue avant d'être affichée.
"""

from __future__ import annotations

import re
from typing import Iterable, Optional

from utils.titles import _balanced, _is_mostly_upper, _keep_upper, _tidy, smart_title_case, strip_venue_suffix

LONG = 90       # au-delà, un titre est une phrase
SHORT_MAX = 60  # une longueur encore lisible d'un coup d'œil
TWO_LINES = 48  # deux lignes d'une ligne de liste sur un téléphone de 390 px : la longueur visée
SHORT_MIN = 10

_UP = "A-ZÀ-ÖØ-ÞŒŸ"
_SHOUT_RE = re.compile(rf"(?<![\w'’])[{_UP}][{_UP}'’\-]+(?:\s+(?:&\s+)?[{_UP}][{_UP}'’\-]*)+(?![\w'’])")


def soften(title: str, artists: Iterable[str] = ()) -> str:
    """Titre sans passage crié. `artists` : noms officiels de la fiche, gardés comme ils s'écrivent."""
    keep = {a.strip() for a in artists}
    if title.strip() in keep:
        return title

    def fix(m) -> str:
        said = m.group(0)
        words = said.split()
        if said in keep or any(n in said for n in _AS_IS) or sum(not _keep_upper(w) and len(w) > 2 for w in words) < 2 or not _is_mostly_upper(said):
            return said
        return smart_title_case(said)

    return _SHOUT_RE.sub(fix, title)


# Noms qui s'écrivent ainsi.
_AS_IS = {"MAC VAL", "AP-HP"}

# Ce qui n'aide pas à choisir : le genre entre parenthèses, le nom du guide, l'horaire.
_LABEL_RE = re.compile(rf"^\s*[(\[][{_UP} \-'’+/]{{4,}}[)\]]\s*")
_GUIDE_RE = re.compile(r"\s+par\s+[A-ZÀ-Ý][\w'’\-]+(?:\s+[A-ZÀ-Ý][\w'’\-]+){1,3}\s*$")
_WHEN_RE = re.compile(r"^\s*(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+\d{1,2}\s[^:]{0,45}:\s*", re.I)
# Une coupe ne finit pas sur un mot qui attend la suite (« … écrit », « … en lien », « … voyage et »).
_DANGLING_RE = re.compile(
    r"(?:[\s,;]+(?:et|ou|ni|de|du|des|d['’]|la|le|les|l['’]|un|une|à|a|au|aux|en|sur|par|pour|avec|dans|dont|qui|que|ou comment|"
    r"comment|comment être|écrit|créée?|en lien|autour|présentent?|proposée?|en hommage|du \d{1,2}))+\s*$", re.I)
_TAIL_RE = re.compile(r"\s+(?:ouverts?|sur réservation|en présence|sous la direction|accompagné|avec la participation)\b.*$", re.I)
_STRONG_RE = re.compile(r"\s+[–—|/]\s+|\s+-\s+|\s*:\s+|(?<=[a-zà-ÿ»”\"])[.!?…]+\s+(?=[A-ZÀ-Ý])|\.\.\.\s+|\s*\(")
_WEAK_RE = re.compile(r",\s+|\s+(?:et pratique|en passant par|à l'occasion|autour d|à travers|dans les?|au|à l['’]|à la|avec|pour|ouverts?|consacrée?)\b")
_GENERIC = re.compile(
    r"^(?:la |le |les |une? )?(?:visites?|ateliers?|rencontres?|concerts?|soirées?|expositions?|projections?|conférences?|colloques?|"
    r"stages?|lectures?|cours|spectacles?|université|nuits? de la lecture|signature|dimanche|prix)\b(?:[\s\w'’()\-]{0,24})$", re.I)


def _good(t: str) -> bool:
    return SHORT_MIN <= len(t) <= SHORT_MAX and _balanced(t) and not _GENERIC.match(t)


def _head(t: str) -> str:
    return _tidy(_DANGLING_RE.sub("", _tidy(t)))


def cut(title: str, venue: Optional[str] = None, longer: bool = False) -> Optional[str]:
    """Titre court proposé pour une phrase, ou None quand aucune coupe n'est sûre (à écrire à la main).
    `longer` : la coupe la plus franche donne le même titre à plusieurs fiches (« Paris sport proximité »),
    on garde la suite aussi loin que possible."""
    t = _tidy(_WHEN_RE.sub("", _LABEL_RE.sub("", title)))
    t = _GUIDE_RE.sub("", t)
    if venue:
        t = strip_venue_suffix(t, [venue]) or t
    t = _tidy(t)
    t = _tidy(_TAIL_RE.sub("", t))
    if _good(t):
        return soften(t)
    strong, weak = ([h for m in rx.finditer(t) if _good(h := _head(t[:m.start()]))] for rx in (_STRONG_RE, _WEAK_RE))
    heads = (strong + weak) if longer else (strong or weak)
    if heads:
        return soften(max(heads if longer else [h for h in heads if len(h) <= TWO_LINES] or heads, key=len))
    # « Visite guidée : L'île de la Cité. Le berceau… » : le genre seul ne dit rien, la suite oui
    m = _STRONG_RE.search(t)
    if m and _GENERIC.match(_tidy(t[:m.start()])):
        rest = _tidy(t[m.end():])
        if rest and len(rest) < len(t):
            return cut(rest[:1].upper() + rest[1:], venue, longer)
    return None
