-- Retour arrière de 0015_plusieurs_choix_et_recherches.sql.
-- À jouer seulement APRÈS avoir redéployé un code qui n'utilise plus ces tables et colonnes.
-- ATTENTION : efface les liens à plusieurs choix, les recherches suivies et les réponses « Tu y es allé ? ».

BEGIN;

DROP TABLE IF EXISTS event_poll_replies;
DROP TABLE IF EXISTS event_poll_options;
DROP TABLE IF EXISTS event_polls;
DROP TABLE IF EXISTS saved_searches;
DROP TABLE IF EXISTS outing_feedback;

DELETE FROM alert_deliveries WHERE kind IN ('search', 'ending');
ALTER TABLE alert_deliveries DROP CONSTRAINT IF EXISTS alert_deliveries_kind_check;
ALTER TABLE alert_deliveries ADD CONSTRAINT alert_deliveries_kind_check CHECK (kind IN ('new_date', 'on_sale', 'reminder'));

ALTER TABLE alert_settings DROP COLUMN IF EXISTS notify_search;
ALTER TABLE alert_settings DROP COLUMN IF EXISTS notify_ending;
DELETE FROM app_flags WHERE key = 'alerts_ending';

COMMIT;
