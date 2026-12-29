-- 0020 · Contrôle du catalogue (29/12/2026, CAT-005, CAT-007, CAT-008, CAT-009)
--
-- 1. catalog_corrections : un champ corrigé à la main, avec sa date et sa raison. Tant que la correction n'est pas
--    levée (lifted_at), la base elle-même garde la valeur : six étapes de l'import écrivent dans events, en protéger
--    une seule laisserait passer les autres. Quand la source se met à dire autre chose que ce qu'elle disait le jour
--    de la correction, sa nouvelle valeur est notée (source_now) et la fiche revient dans la liste de contrôle.
-- 2. catalog_checks : « c'est juste ». Le motif se tait tant que rien n'a changé (seen).
-- 3. catalog_pairs : paires proches à relire. « same » = réunies, « two » = deux séances, « later » = à laisser.
-- 4. catalog_titles : titre d'origine → titre court. « proposed » n'est jamais affiché.
-- 5. events.short_title (listes et partage), events.price_before et price_changed_at (« prix changé hier »).
--
-- Additive et rejouable. Sans ligne dans ces tables, rien ne change à l'écran. À appliquer AVANT le code et l'import.
-- Retour arrière : 0020_controle_du_catalogue_RETOUR_ARRIERE.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE events ADD COLUMN IF NOT EXISTS short_title text NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_before integer NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS price_changed_at timestamptz NULL;

CREATE TABLE IF NOT EXISTS catalog_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NULL REFERENCES events(id) ON DELETE CASCADE,
  venue_id uuid NULL REFERENCES venues(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('title', 'date', 'venue', 'price', 'category', 'state', 'address')),
  value jsonb NOT NULL,          -- colonnes gardées
  source_value jsonb NOT NULL,   -- ce que disait la source le jour de la correction
  source_now jsonb NULL,         -- ce qu'elle dit maintenant, si elle a changé d'avis
  source_changed_at timestamptz NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  lifted_at timestamptz NULL,
  CHECK (num_nonnulls(event_id, venue_id) = 1 AND (field = 'address') = (venue_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_corrections_event_key ON catalog_corrections (event_id, field) WHERE lifted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS catalog_corrections_venue_key ON catalog_corrections (venue_id, field) WHERE lifted_at IS NULL;

CREATE TABLE IF NOT EXISTS catalog_checks (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  motif text NOT NULL,
  seen text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, motif)
);

CREATE TABLE IF NOT EXISTS catalog_pairs (
  kind text NOT NULL CHECK (kind IN ('event', 'venue')),
  a uuid NOT NULL,
  b uuid NOT NULL,
  score real NOT NULL DEFAULT 0,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  decision text NULL CHECK (decision IN ('same', 'two', 'later')),
  kept uuid NULL,
  moved uuid[] NOT NULL DEFAULT '{}',   -- lignes qui suivaient l'autre fiche, remises en place si on sépare
  decided_at timestamptz NULL,
  undone_at timestamptz NULL,
  PRIMARY KEY (kind, a, b),
  CHECK (a < b),
  CHECK ((decision IS NOT DISTINCT FROM 'same') = (kept IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS catalog_titles (
  title text PRIMARY KEY,
  short text NULL,
  state text NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'ok', 'refused')),
  rule text NOT NULL CHECK (rule IN ('caps', 'cut', 'hand')),
  proposed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz NULL,
  CHECK (state <> 'ok' OR length(btrim(coalesce(short, ''))) BETWEEN 2 AND 90)
);

ALTER TABLE catalog_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_titles ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON catalog_corrections, catalog_checks, catalog_pairs, catalog_titles FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- Les colonnes de `cols` (clés de l'objet) telles que la ligne les porte.
CREATE OR REPLACE FUNCTION catalog_pick(line jsonb, cols jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(k, line -> k), '{}'::jsonb) FROM jsonb_object_keys(cols) k
$$;

CREATE OR REPLACE FUNCTION keep_event_corrections() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  c record;
  kept events%ROWTYPE;
  by_hand boolean := false;  -- un prix corrigé à la main n'est pas « un prix qui a changé »
BEGIN
  FOR c IN SELECT id, field, value, source_value, source_now, catalog_pick(value, source_value) AS main
           FROM catalog_corrections WHERE event_id = NEW.id AND lifted_at IS NULL
  LOOP
    -- Une fiche masquée peut toujours se terminer ou être refusée : seule sa remise en ligne est bloquée.
    IF c.field = 'state' AND c.value ? 'status' AND NEW.status NOT IN ('active', 'draft') THEN CONTINUE; END IF;
    kept := jsonb_populate_record(NEW, c.main);
    IF kept IS DISTINCT FROM NEW THEN  -- l'écriture en cours dit autre chose que la correction
      IF jsonb_populate_record(NEW, c.source_value) IS NOT DISTINCT FROM NEW THEN
        IF c.source_now IS NOT NULL THEN  -- la source est revenue à sa première version
          UPDATE catalog_corrections SET source_now = NULL, source_changed_at = NULL WHERE id = c.id;
        END IF;
      ELSIF c.source_now IS NULL OR jsonb_populate_record(NEW, c.source_now) IS DISTINCT FROM NEW THEN
        UPDATE catalog_corrections SET source_now = catalog_pick(to_jsonb(NEW), c.source_value), source_changed_at = now()
        WHERE id = c.id;
      END IF;
    END IF;
    NEW := jsonb_populate_record(NEW, c.value);
    by_hand := by_hand OR c.field = 'price';
    IF c.value ->> 'ticket_shown' = 'sold_out' THEN
      NEW.ticket_shown_at := now();  -- « complet » vérifié à la main : ne vieillit pas tant que l'import tourne
      NEW.ticket_shown_source := 'hand';
    END IF;
  END LOOP;

  IF NEW.title IS DISTINCT FROM OLD.title AND NEW.short_title IS NOT DISTINCT FROM OLD.short_title THEN
    NEW.short_title := NULL;  -- un titre court ne vaut que pour le titre qu'il raccourcit
  END IF;
  IF NOT by_hand AND OLD.price_status = 'paid' AND NEW.price_status = 'paid' AND OLD.price_min > 0 AND NEW.price_min > 0
     AND NEW.price_min <> OLD.price_min THEN
    NEW.price_before := OLD.price_min;
    NEW.price_changed_at := now();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS events_keep_corrections ON events;
CREATE TRIGGER events_keep_corrections
  BEFORE UPDATE OF title, start_date, end_date, time_known, days_known, sessions, venue_id, category_id, status, ticket_shown,
    price_min, price_max, is_free, price_status, price_from ON events
  FOR EACH ROW EXECUTE FUNCTION keep_event_corrections();

CREATE OR REPLACE FUNCTION keep_venue_corrections() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  c record;
  kept venues%ROWTYPE;
BEGIN
  FOR c IN SELECT id, value, source_value, source_now, catalog_pick(value, source_value) AS main
           FROM catalog_corrections WHERE venue_id = NEW.id AND lifted_at IS NULL
  LOOP
    kept := jsonb_populate_record(NEW, c.main);
    IF kept IS DISTINCT FROM NEW AND jsonb_populate_record(NEW, c.source_value) IS DISTINCT FROM NEW
       AND (c.source_now IS NULL OR jsonb_populate_record(NEW, c.source_now) IS DISTINCT FROM NEW) THEN
      UPDATE catalog_corrections SET source_now = catalog_pick(to_jsonb(NEW), c.source_value), source_changed_at = now()
      WHERE id = c.id;
    END IF;
    NEW := jsonb_populate_record(NEW, c.value);
  END LOOP;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS venues_keep_corrections ON venues;
CREATE TRIGGER venues_keep_corrections
  BEFORE UPDATE OF address, zip_code, arrondissement, city, lat, lng ON venues
  FOR EACH ROW EXECUTE FUNCTION keep_venue_corrections();

COMMIT;
