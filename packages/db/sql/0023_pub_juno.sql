-- 0023 · L'interrupteur des pubs pour Juno (30/12/2026, PUB-001)
--
-- app_flags 'pub_juno' : ÉTEINT. Aucune pub ne s'affiche tant qu'on ne l'allume pas.
-- Rien d'autre : les textes et les photos sont dans le code, les clics vont dans les compteurs de 0016.
-- Additive et rejouable.
--
-- Allumer   : update app_flags set enabled = true,  updated_at = now() where key = 'pub_juno';
-- Éteindre  : update app_flags set enabled = false, updated_at = now() where key = 'pub_juno';
-- Effet tout de suite sur Ce soir et Agenda, en 5 minutes sur l'accueil, en 10 minutes sur les fiches.

BEGIN;
SET LOCAL lock_timeout = '5s';

INSERT INTO app_flags (key, enabled) VALUES ('pub_juno', false) ON CONFLICT (key) DO NOTHING;

COMMIT;

-- Contrôle : select enabled from app_flags where key = 'pub_juno';   -- false
