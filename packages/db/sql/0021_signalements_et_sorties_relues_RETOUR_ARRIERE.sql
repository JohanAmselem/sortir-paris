-- Retour arrière de 0021 : à jouer APRÈS avoir remis en ligne le code d'avant. Les signalements et relectures sont effacés.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE IF EXISTS catalog_reports, evening_checks;
DELETE FROM app_flags WHERE key = 'sorties_verifiees';
COMMIT;
