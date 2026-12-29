-- Retour arrière de 0022 : à jouer APRÈS avoir remis en ligne le code d'avant. Tout le monde revient au jeudi, chaque semaine ;
-- les fréquences, les lieux et les artistes choisis sans compte sont effacés.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE newsletter_subscribers DROP CONSTRAINT IF EXISTS newsletter_subscribers_frequency_check;
ALTER TABLE newsletter_subscribers DROP COLUMN IF EXISTS frequency, DROP COLUMN IF EXISTS venue_ids, DROP COLUMN IF EXISTS artists;
COMMIT;
