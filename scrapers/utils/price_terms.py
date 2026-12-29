"""Ce que veut dire un prix (CAT-004) et ce qu'il faut faire pour entrer (FIC-005).

Tout vient d'une phrase écrite par la source : jamais une déduction.
"""

from __future__ import annotations

import re
from typing import Optional

from utils.normalize import _fold

_FROM = re.compile(r"\b(a partir de|des) (\d{1,4}(?:[.,]\d{1,2})?) ?(eur|euros?|€)")
_GROUP = re.compile(
    r"\b(prix|tarif|€|eur|euros?) ?(par|pour (le|un|tout le)) (groupe|equipe|salle|session privee)\b"
    r"|\d ?(eur|euros?|€) ?(/|par|pour (le|un|tout le)) ?(groupe|equipe|salle)\b"
    r"|\btarif (de )?groupe unique\b|\bprix de la salle\b"
    r"|\d ?(eur|euros?|€) (pour|les) (2|3|4|5|6|7|8|deux|trois|quatre|cinq|six) (joueurs|personnes|participants)"
)
_EACH = re.compile(r"\bpar (personne|pers|joueur|participant|tete)\b|€ ?/ ?pers")
_DRINK = re.compile(r"\bconso(mmation)?s? (est |sont )?(obligatoire|minimum|exigee|requise)|\b(1|une) conso(mmation)? (minimum|obligatoire|par personne)")
_MEMBER = re.compile(r"\badhesion (annuelle |a l'association )?(est )?(obligatoire|necessaire|requise|indispensable)|\breserve aux adherents")
_HAT = re.compile(r"\b(au|sortie au) chapeau\b|\b(participation|prix|contribution)s? (est )?libres?( et consciente?s?| et necessaire)?\b|\blibre participation\b")
_OPEN = re.compile(r"\bentree libre\b|\bacces libre\b|\bsans (reservation|inscription)\b")
_BOOK = re.compile(
    r"\bsur (reservation|inscription)\b|\b(reservation|inscription)s? (est |sont )?(obligatoire|necessaire|requise|indispensable|conseillee|recommandee|en ligne)"
    r"|\bs'inscrire\b|\b(inscrivez|reservez)[ -]"
)
_NO_BOOK = re.compile(r"\bsans (reservation|inscription)\b")


def price_terms(*texts: Optional[str]) -> dict:
    """Prix à partir de, prix de groupe, condition, mode d'entrée, lus dans les textes de la source."""
    t = _fold(" . ".join(x for x in texts if x)).replace("’", "'")
    entry = None
    if _BOOK.search(t) and not _NO_BOOK.search(t):
        entry = "registration"
    elif _OPEN.search(t):
        entry = "open"
    return {
        "price_from": bool(_FROM.search(t)),
        "price_group": bool(_GROUP.search(t)) and not _EACH.search(t),
        "price_condition": ("consommation" if _DRINK.search(t) else "adhesion" if _MEMBER.search(t)
                            else "chapeau" if _HAT.search(t) else None),
        "entry_mode": entry,
    }
