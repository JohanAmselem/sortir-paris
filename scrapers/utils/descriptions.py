"""
Nettoyage du début des descriptions (Ticketmaster surtout, reprises par Offi et OpenAgenda) :
numéros de licence d'entrepreneur de spectacles, mention du producteur et limite de billets
collés avant le vrai texte :

  « LIVE NATION PRÉSENTE : ROLE MODEL L-R-25-3202 / L-R-22-1699Achat limité à 6 billets par
  commande.Role Model (Tucker Pillsbury) s'est d'abord fait remarquer… »
  → « Role Model (Tucker Pillsbury) s'est d'abord fait remarquer… »

Appliqué à la collecte (validation) et au rattrapage (tools/backfill_affichage.py).
Prudent : sans numéro de licence reconnu dans les premiers caractères, seul « Achat limité
à N billets par commande. » est retiré ; le corps du texte n'est jamais modifié.
"""

from __future__ import annotations

import re
from typing import Optional

# L-R-25-3202 · LR-22-0216 · R-2022006816 · R2022008495 · L-D-24-6820 · PLATESV-R-2025-000527
# · 2L-R-25-3432 · 3-013909 · L2-013910 ; le « 2 » de tête est la catégorie de licence.
_NUM = (r"(?:PLATESV[\s-]*)?(?:(?:[1-6]\s*-?\s*)?L\s?[-.]?\s?[RD]\s?[-.]?\s?(?:20)?\d{2}\s?-\s?\d{3,7}"
        r"|(?:PLATESV[\s-]*)?\b[RD]-?20\d{2}-?\d{5,7}|(?<!L-)\bR-\d{2}-\d{3,6}|L?[1-6]\s?-\s?\d{6,7})")
_LABEL = r"(?:(?:num[ée]ros?\s+de\s+)?licen[cs]es?(?:\s*n\s*°)?|n\s*°|L[1-3]\s*:)"
_SEP = r"(?:\s*(?:[/&,;|]|\bet\b|-)\s*)"
_RUN_RE = re.compile(
    rf"\(?\s*(?:{_LABEL}\s*:?\s*)*{_NUM}(?:{_SEP}(?:{_LABEL}\s*:?\s*)*(?:{_NUM}|\d{{4,7}}(?!\d)))*\s*\)?", re.I)
_PRESENTS_RE = re.compile(r"^[\s:–—-]*(?:vous\s+)?pr[ée]sente(?:nt|(?=[A-ZÀ-Þ\s:]|$))\s*[:–—-]?\s*", re.I)
_LIMIT_RE = re.compile(
    r"^\s*(?:achat\s+limit[ée]\s+à\s+\d+\s+(?:billets?|places?)(?:\s+par\s+(?:commande|personne|acheteur|client))?"
    r"|le\s+nombre\s+de\s+places?\s+est\s+limit[ée]\s+à\s+\d+(?:\s+par\s+(?:commande|personne))?)\s*[.!]?\s*", re.I)
# Un en-tête de producteur : la licence arrive tôt, avant toute vraie phrase.
HEAD_CHARS = 160
MIN_BODY = 30


def _strip_limits(text: str) -> str:
    while True:
        new = _LIMIT_RE.sub("", text, count=1)
        if new == text:
            return text
        text = new


_MD_LINK_RE = re.compile(r"!?\[([^\[\]]*)\]\((?:https?:|mailto:|tel:|/)[^\s)]*(?:\s+\"[^\"]*\")?\)", re.I)
_MD_HEAD_RE = re.compile(r"(?:^|(?<=\s))#{1,6}\s+(?=\S)")
_MD_BOLD_RE = re.compile(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", re.S)
_MD_ITALIC_RE = re.compile(r"(?<![\w*])\*(?=[^\s*])([^*\n]{1,200}?)(?<=[^\s*])\*(?![\w*])")
_MD_ESCAPE_RE = re.compile(r"\\([\\`*_{}\[\]()#+.!~>|-])")


def strip_markdown(text: Optional[str]) -> Optional[str]:
    """« ### **Découvrez l’équitation !** » → « Découvrez l’équitation ! » (OpenAgenda, Meetup…).
    Même règle à l'affichage : apps/web/src/lib/plain-text.ts."""
    if not text or not re.search(r"[*_#\[\\]", text):
        return text
    t = _MD_LINK_RE.sub(r"\1", text)
    t = _MD_HEAD_RE.sub("", t)
    t = _MD_BOLD_RE.sub(r"\2", t)
    t = _MD_ITALIC_RE.sub(r"\1", t)
    t = _MD_ESCAPE_RE.sub(r"\1", t.replace("**", "")).replace("**", "")
    return re.sub(r"[ \t]{2,}", " ", t).strip()


def clean_description(text: Optional[str]) -> Optional[str]:
    """Description sans balises ni en-tête administratif ; None quand il ne reste rien d'utile."""
    if not text:
        return text
    raw, text = text, strip_markdown(text)
    if not text:
        return None
    t = _strip_limits(text)
    stripped = False
    for _ in range(3):  # plusieurs producteurs à la suite
        m = _RUN_RE.search(t[:HEAD_CHARS + 120])
        if not m or m.start() > HEAD_CHARS or re.search(r"[.!?…]\s+\S", t[:m.start()]):
            break
        t = t[m.end():].lstrip(" :–—-/.,;)\n")
        t = _strip_limits(_PRESENTS_RE.sub("", t, count=1))
        stripped = True
    if t == text:
        return text
    t = t.strip()
    if len(t) < MIN_BODY:
        return None if stripped or not t else t
    return t


def clean_short_desc(short: Optional[str], old_desc: Optional[str], new_desc: Optional[str]) -> Optional[str]:
    """L'accroche tirée du début de la description suit son nettoyage ; une accroche écrite
    à part est nettoyée pour elle-même."""
    from utils.normalize import truncate

    if not short:
        return short
    if old_desc and old_desc != new_desc and old_desc.startswith(short.rstrip("…")):
        return truncate(new_desc)
    return clean_description(short)
