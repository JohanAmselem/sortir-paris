-- Retour arrière de 0020 : à jouer APRÈS avoir remis en ligne le code et l'import d'avant.
-- Les corrections cessent d'être protégées : l'import suivant remet ce que dit la source.
-- Les fiches réunies à la main le restent (canonical_event_id, canonical_venue_id). Pour les séparer aussi,
-- jouer d'abord les deux UPDATE en commentaire.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- UPDATE events e SET canonical_event_id = NULL FROM catalog_pairs p
--   WHERE p.kind = 'event' AND p.decision = 'same' AND e.id IN (p.a, p.b) AND e.id <> p.kept AND e.canonical_event_id = p.kept;
-- UPDATE venues v SET canonical_venue_id = NULL FROM catalog_pairs p
--   WHERE p.kind = 'venue' AND p.decision = 'same' AND v.id IN (p.a, p.b) AND v.id <> p.kept AND v.canonical_venue_id = p.kept;
DROP TRIGGER IF EXISTS events_keep_corrections ON events;
DROP TRIGGER IF EXISTS venues_keep_corrections ON venues;
DROP FUNCTION IF EXISTS keep_event_corrections();
DROP FUNCTION IF EXISTS keep_venue_corrections();
DROP FUNCTION IF EXISTS catalog_pick(jsonb, jsonb);
DROP TABLE IF EXISTS catalog_corrections, catalog_checks, catalog_pairs, catalog_titles;
ALTER TABLE events DROP COLUMN IF EXISTS short_title, DROP COLUMN IF EXISTS price_before, DROP COLUMN IF EXISTS price_changed_at;
COMMIT;
