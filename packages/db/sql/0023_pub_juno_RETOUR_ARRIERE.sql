-- Retour arrière de 0023 : sans cette ligne, aucune pub ne s'affiche. Peut se jouer avant ou après le code.
BEGIN;
SET LOCAL lock_timeout = '5s';
DELETE FROM app_flags WHERE key = 'pub_juno';
COMMIT;
