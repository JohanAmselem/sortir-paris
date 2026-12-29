-- 0022 · Une lettre au rythme choisi, avec des lieux et des artistes (29/12/2026, LET-002)
--
-- newsletter_subscribers, trois colonnes :
--   frequency : chaque semaine, toutes les deux semaines ou une fois par mois. « Chaque semaine » pour les abonnés d'aujourd'hui.
--   venue_ids : les lieux choisis sans compte. Un membre garde une seule liste, user_follows : ces deux colonnes restent alors vides.
--   artists   : les artistes choisis sans compte, tels qu'on les écrit (la clé se calcule, lib/artists.ts).
--
-- La lettre reste éteinte (app_flags.letter) : ce fichier n'envoie rien.
-- Additive et rejouable : aucune donnée existante n'est modifiée. À appliquer AVANT le code.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS frequency text NOT NULL DEFAULT 'weekly';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS venue_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS artists text[] NOT NULL DEFAULT '{}';
DO $$ BEGIN
  ALTER TABLE newsletter_subscribers ADD CONSTRAINT newsletter_subscribers_frequency_check CHECK (frequency IN ('weekly', 'biweekly', 'monthly'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;

-- Contrôle : select frequency, count(*) from newsletter_subscribers group by 1;   -- « weekly » partout
