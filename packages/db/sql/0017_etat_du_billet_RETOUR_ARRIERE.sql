-- Retour arrière de 0017. À jouer APRÈS avoir redéployé un site et un import qui ne lisent plus ces colonnes.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE events DROP COLUMN IF EXISTS ticket_state;
ALTER TABLE events DROP COLUMN IF EXISTS ticket_checked_at;
ALTER TABLE events DROP COLUMN IF EXISTS ticket_shown;
ALTER TABLE events DROP COLUMN IF EXISTS ticket_shown_at;
ALTER TABLE events DROP COLUMN IF EXISTS ticket_shown_source;
ALTER TABLE events DROP COLUMN IF EXISTS link_failures;
ALTER TABLE events DROP COLUMN IF EXISTS link_checked_at;
COMMIT;
