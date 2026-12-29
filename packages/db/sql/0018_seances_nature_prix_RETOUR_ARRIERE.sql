-- Retour arrière de 0018 : à jouer APRÈS avoir remis en ligne le code et l'import d'avant.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE events
  DROP COLUMN IF EXISTS days_known, DROP COLUMN IF EXISTS sessions, DROP COLUMN IF EXISTS session_minutes,
  DROP COLUMN IF EXISTS nature, DROP COLUMN IF EXISTS price_from, DROP COLUMN IF EXISTS price_group,
  DROP COLUMN IF EXISTS price_condition, DROP COLUMN IF EXISTS entry_mode;
DROP TABLE IF EXISTS event_facts;
COMMIT;
