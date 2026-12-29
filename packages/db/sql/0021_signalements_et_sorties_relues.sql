-- 0021 · Signaler une erreur, sorties relues le soir (29/12/2026, IDE-005, IDE-003)
--
-- 1. catalog_reports : « c'est complet », « mauvais prix »… en un geste, sans compte ni texte. Une ligne par fiche, motif
--    et appareil : le même appareil ne compte qu'une fois. L'appareil est l'empreinte d'un numéro tiré au hasard dans le
--    navigateur, effacée au bout de 30 jours avec le signalement. Aucun déclencheur : rien ici ne modifie une fiche.
-- 2. evening_checks : les trois sorties relues à la main entre 18 h et 18 h 30, avec l'heure et le prix lus. Si la fiche
--    change ensuite, la relecture ne vaut plus. Rien ne s'affiche tant que l'interrupteur « sorties_verifiees » est éteint.
--
-- Additive et rejouable. À appliquer AVANT le code.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS catalog_reports (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('soldout', 'date', 'venue', 'price')),
  device text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, kind, device)
);
CREATE INDEX IF NOT EXISTS catalog_reports_device_idx ON catalog_reports (device, created_at);

CREATE TABLE IF NOT EXISTS evening_checks (
  day date NOT NULL,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL,
  proof_url text NOT NULL,
  start_date timestamptz NOT NULL,
  price_min integer NOT NULL,
  still_right boolean NULL,  -- relue à 19 h : juste ou fausse
  PRIMARY KEY (day, event_id),
  CHECK ((checked_at AT TIME ZONE 'Europe/Paris')::date = day
     AND (checked_at AT TIME ZONE 'Europe/Paris')::time BETWEEN '18:00' AND '18:30')
);

ALTER TABLE catalog_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE evening_checks ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON catalog_reports, evening_checks FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

INSERT INTO app_flags (key, enabled) VALUES ('sorties_verifiees', false) ON CONFLICT (key) DO NOTHING;

COMMIT;
