-- Retour arrière de 0014_lettre_et_invitations.sql.
-- À jouer seulement APRÈS avoir redéployé un code qui n'utilise plus ces tables et colonnes.
-- ATTENTION : efface le journal des lettres, les goûts des abonnés, les invitations et les adresses d'agenda.
-- La protection par ligne des tables de sauvegarde est laissée en place.

BEGIN;

DROP TABLE IF EXISTS event_invite_replies;
DROP TABLE IF EXISTS event_invites;
DROP TABLE IF EXISTS calendar_feeds;
DROP TABLE IF EXISTS app_flags;
DROP TABLE IF EXISTS newsletter_deliveries;

ALTER TABLE user_preferences DROP CONSTRAINT IF EXISTS user_preferences_budget_check;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS budget;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS genres;

DROP INDEX IF EXISTS newsletter_subscribers_manage_token_key;
DROP INDEX IF EXISTS idx_newsletter_subscribers_user;
ALTER TABLE newsletter_subscribers DROP CONSTRAINT IF EXISTS newsletter_subscribers_budget_check;
ALTER TABLE newsletter_subscribers DROP CONSTRAINT IF EXISTS newsletter_subscribers_stopped_check;
ALTER TABLE newsletter_subscribers
  DROP COLUMN IF EXISTS user_id, DROP COLUMN IF EXISTS categories, DROP COLUMN IF EXISTS genres,
  DROP COLUMN IF EXISTS family, DROP COLUMN IF EXISTS zones, DROP COLUMN IF EXISTS budget,
  DROP COLUMN IF EXISTS consent_at, DROP COLUMN IF EXISTS consent_text, DROP COLUMN IF EXISTS paused_until,
  DROP COLUMN IF EXISTS stopped_reason, DROP COLUMN IF EXISTS stopped_at, DROP COLUMN IF EXISTS manage_token;

COMMIT;
