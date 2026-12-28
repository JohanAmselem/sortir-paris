-- Retour arrière de 0016 (mesure des visites). Les totaux déjà lus par le tableau de bord y restent.
-- Pour arrêter le comptage sans rien supprimer : update app_flags set enabled = false where key = 'mesure_visites';
-- Le code peut rester en ligne : sans ces fonctions, une page s'affiche normalement, elle n'est juste plus comptée.

BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS mesure_page(text, text, text, text);
DROP FUNCTION IF EXISTS mesure_appli(text, text);
DROP FUNCTION IF EXISTS mesure_visiteur(date, text, text);
DROP FUNCTION IF EXISTS mesure_ajouter(date, text, text);
DROP FUNCTION IF EXISTS mesure_purger();
DROP TABLE IF EXISTS mesure_empreintes;
DROP TABLE IF EXISTS mesure_cles;
DROP TABLE IF EXISTS mesure_compteurs;
DELETE FROM app_flags WHERE key = 'mesure_visites';
COMMIT;
