-- Retour arrière de 0019 : à jouer APRÈS avoir remis en ligne le code d'avant.
-- ATTENTION : efface les liens créés sans compte. Pour les laisser lisibles, attendre leur effacement normal
-- (30 jours après la sortie) : remettre l'ancien code suffit à redemander la connexion.
BEGIN;
SET LOCAL lock_timeout = '5s';
DELETE FROM event_invites WHERE user_id IS NULL;
DELETE FROM event_polls WHERE user_id IS NULL;
-- L'ancien code ne sait pas afficher un choix à une seule sortie ni la séance choisie.
ALTER TABLE event_poll_options DROP COLUMN IF EXISTS session_at;
DROP INDEX IF EXISTS event_invites_device_event_key;
DROP INDEX IF EXISTS event_polls_device_events_key;
ALTER TABLE event_invites DROP CONSTRAINT IF EXISTS event_invites_host_check, DROP COLUMN IF EXISTS device_key;
ALTER TABLE event_polls DROP CONSTRAINT IF EXISTS event_polls_host_check, DROP COLUMN IF EXISTS device_key;
ALTER TABLE event_invites ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE event_polls ALTER COLUMN user_id SET NOT NULL;
COMMIT;
