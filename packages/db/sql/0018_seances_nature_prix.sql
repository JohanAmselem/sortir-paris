-- 0018 · Vraies séances, nature d'une fiche et sens de son prix (29/12/2026, CAT-002, CAT-003, CAT-004)
--
-- 1. event_facts : ce qu'une source dit de SA ligne (toutes ses séances, prix pour un groupe, condition,
--    entrée libre). Écrite par l'import, lue par l'étape « facts » de cron.py --post.
-- 2. events.* : ce qui est retenu pour la fiche affichée, ses doublons comparés. Le site ne lit que ces colonnes.
--      days_known : 'all' = toutes les séances sont connues (sessions) ; 'next' = seule la prochaine est sûre
--                   (start_date) ; 'unknown' = une période, sans les jours.
--      nature     : 'sortie', 'lieu', 'cours', 'pass', 'bon_cadeau', 'repas'.
--
-- Les valeurs par défaut ne changent rien à l'écran. Additive et rejouable. À appliquer AVANT le code et l'import.
-- Retour arrière : 0018_seances_nature_prix_RETOUR_ARRIERE.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS event_facts (
  event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  days_known text NOT NULL DEFAULT 'unknown' CHECK (days_known IN ('all', 'next', 'unknown')),
  sessions timestamptz[] NULL,
  session_minutes integer NULL,
  price_from boolean NOT NULL DEFAULT false,
  price_group boolean NOT NULL DEFAULT false,
  price_condition text NULL CHECK (price_condition IN ('consommation', 'adhesion', 'chapeau')),
  entry_mode text NULL CHECK (entry_mode IN ('open', 'registration')),
  read_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE event_facts ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON event_facts FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

ALTER TABLE events ADD COLUMN IF NOT EXISTS days_known text NOT NULL DEFAULT 'unknown';
ALTER TABLE events ADD COLUMN IF NOT EXISTS sessions timestamptz[] NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS session_minutes integer NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS nature text NOT NULL DEFAULT 'sortie';
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_from boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_group boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_condition text NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS entry_mode text NULL;

DO $$ BEGIN
  ALTER TABLE events ADD CONSTRAINT events_days_known_check CHECK (days_known IN ('all', 'next', 'unknown')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE events ADD CONSTRAINT events_nature_check
    CHECK (nature IN ('sortie', 'lieu', 'cours', 'pass', 'bon_cadeau', 'repas')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
