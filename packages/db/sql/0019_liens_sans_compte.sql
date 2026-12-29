-- 0019 : proposer une sortie sans compte (PAR-003).
-- Un lien appartient à un membre, ou à un appareil : l'empreinte d'un numéro tiré au hasard dans le navigateur.
-- Elle sert à limiter le nombre de liens par jour et à redonner le même lien. Ni adresse IP, ni prénom.
-- L'effacement 30 jours après la sortie (tâche quotidienne) vaut aussi pour ces liens.
-- Une option de choix garde aussi la séance proposée : une pièce se joue plusieurs soirs, les amis doivent savoir lequel.
-- À jouer AVANT le code qui l'utilise : l'ancien code continue de marcher.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE event_invites ADD COLUMN IF NOT EXISTS device_key text NULL;
ALTER TABLE event_polls ADD COLUMN IF NOT EXISTS device_key text NULL;
ALTER TABLE event_poll_options ADD COLUMN IF NOT EXISTS session_at timestamptz NULL;
ALTER TABLE event_invites ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE event_polls ALTER COLUMN user_id DROP NOT NULL;

DO $$ BEGIN
  ALTER TABLE event_invites ADD CONSTRAINT event_invites_host_check
    CHECK (num_nonnulls(user_id, device_key) = 1 AND (device_key IS NULL OR device_key ~ '^[0-9a-f]{64}$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE event_polls ADD CONSTRAINT event_polls_host_check
    CHECK (num_nonnulls(user_id, device_key) = 1 AND (device_key IS NULL OR device_key ~ '^[0-9a-f]{64}$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Le même appareil et les mêmes sorties : le même lien. (Les lignes des membres ont device_key NULL : jamais en conflit.)
CREATE UNIQUE INDEX IF NOT EXISTS event_invites_device_event_key ON event_invites (device_key, event_id);
CREATE UNIQUE INDEX IF NOT EXISTS event_polls_device_events_key ON event_polls (device_key, events_key);

COMMIT;
