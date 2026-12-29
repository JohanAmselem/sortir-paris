-- 0017 · « Complet » : l'état du billet publié par la source (29/12/2026, CAT-001 et CAT-010)
--
-- 1. ticket_state / ticket_checked_at : ce que dit la source de la ligne, et quand on l'a lu.
-- 2. ticket_shown / ticket_shown_at / ticket_shown_source : l'état retenu pour la fiche affichée, une fois
--    ses doublons comparés (étape « tickets » de cron.py --post). Le site ne lit que ces trois colonnes.
-- 3. link_failures / link_checked_at : contrôle quotidien du lien de billetterie des sorties mises en avant.
--
-- « unknown » partout au départ : rien ne change à l'écran tant qu'une source n'a rien publié.
-- Additive et rejouable. À appliquer AVANT de déployer le code et l'import.
-- Retour arrière : 0017_etat_du_billet_RETOUR_ARRIERE.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_state text NOT NULL DEFAULT 'unknown';
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_checked_at timestamptz NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_shown text NOT NULL DEFAULT 'unknown';
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_shown_at timestamptz NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_shown_source text NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS link_failures smallint NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS link_checked_at timestamptz NULL;

DO $$ BEGIN
  ALTER TABLE events ADD CONSTRAINT events_ticket_state_check CHECK (ticket_state IN ('sold_out', 'on_sale', 'unknown')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE events ADD CONSTRAINT events_ticket_shown_check CHECK (ticket_shown IN ('sold_out', 'on_sale', 'unknown')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
