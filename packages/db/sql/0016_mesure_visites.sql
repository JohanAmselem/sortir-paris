-- 0016 · Mesure des visites, sans cookie (28/12/2026)
--
-- 1. mesure_compteurs : des nombres par jour (visiteurs, pages, provenances, appareils, appli). Aucune personne.
-- 2. mesure_empreintes : pour ne compter un visiteur qu'une fois par jour. Empreinte de l'adresse IP et du
--    navigateur, mélangée à une clé tirée au hasard chaque jour.
-- 3. mesure_cles : la clé du jour. Clé et empreintes des jours passés sont supprimées : impossible ensuite de
--    relier deux jours entre eux, ou une empreinte à une adresse.
-- 4. app_flags 'mesure_visites' : ALLUMÉ. L'éteindre arrête tout comptage aussitôt, sans rien redéployer.
--
-- Additive et rejouable : aucune donnée existante n'est modifiée ni supprimée.
-- À appliquer AVANT de déployer le code. Retour arrière : 0016_mesure_visites_RETOUR_ARRIERE.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS mesure_compteurs (
  -- Jour de Paris.
  jour date NOT NULL,
  genre text NOT NULL CHECK (genre IN ('visiteurs', 'page', 'provenance', 'appareil', 'appli_utilisateurs', 'appli_ouvertures', 'appli_version')),
  cle text NOT NULL DEFAULT '' CHECK (char_length(cle) <= 160),
  nombre integer NOT NULL DEFAULT 0 CHECK (nombre >= 0),
  PRIMARY KEY (jour, genre, cle)
);

CREATE TABLE IF NOT EXISTS mesure_cles (
  jour date PRIMARY KEY,
  cle bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS mesure_empreintes (
  jour date NOT NULL,
  genre text NOT NULL CHECK (genre IN ('visiteurs', 'appli_utilisateurs')),
  empreinte bytea NOT NULL,
  PRIMARY KEY (jour, genre, empreinte)
);

INSERT INTO app_flags (key, enabled) VALUES ('mesure_visites', true) ON CONFLICT (key) DO NOTHING;

-- Oublie les clés et empreintes des jours passés, et le détail des pages après 13 mois.
CREATE OR REPLACE FUNCTION mesure_purger() RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  DELETE FROM mesure_cles WHERE jour < v_jour;
  DELETE FROM mesure_empreintes WHERE jour < v_jour;
  DELETE FROM mesure_compteurs WHERE genre = 'page' AND jour < v_jour - 400;
END $$;

CREATE OR REPLACE FUNCTION mesure_ajouter(p_jour date, p_genre text, p_cle text) RETURNS void
LANGUAGE sql SET search_path = public, pg_temp AS $$
  INSERT INTO mesure_compteurs AS c (jour, genre, cle, nombre) VALUES (p_jour, p_genre, p_cle, 1)
  ON CONFLICT (jour, genre, cle) DO UPDATE SET nombre = c.nombre + 1;
$$;

-- Un visiteur de plus, seulement à sa première visite du jour.
CREATE OR REPLACE FUNCTION mesure_visiteur(p_jour date, p_genre text, p_empreinte text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_cle bytea; v_nouveau integer;
BEGIN
  SELECT cle INTO v_cle FROM mesure_cles WHERE jour = p_jour;
  IF v_cle IS NULL THEN
    PERFORM mesure_purger();
    INSERT INTO mesure_cles (jour, cle)
    VALUES (p_jour, decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'))
    ON CONFLICT (jour) DO NOTHING;
    SELECT cle INTO v_cle FROM mesure_cles WHERE jour = p_jour;
  END IF;
  INSERT INTO mesure_empreintes (jour, genre, empreinte)
  VALUES (p_jour, p_genre, sha256(v_cle || convert_to(p_empreinte, 'UTF8')))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_nouveau = ROW_COUNT;
  IF v_nouveau > 0 THEN PERFORM mesure_ajouter(p_jour, p_genre, ''); END IF;
END $$;

-- Une page vue. Au-delà de 1 000 pages différentes dans la journée, les nouvelles vont dans « autres_pages ».
CREATE OR REPLACE FUNCTION mesure_page(p_empreinte text, p_page text, p_provenance text, p_appareil text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp SET lock_timeout = '2s' AS $$
DECLARE v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date; v_page text := p_page;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_flags WHERE key = 'mesure_visites' AND enabled) THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM mesure_compteurs WHERE jour = v_jour AND genre = 'page' AND cle = v_page)
    AND (SELECT count(*) FROM mesure_compteurs WHERE jour = v_jour AND genre = 'page') >= 1000 THEN
    v_page := 'autres_pages';
  END IF;
  -- Toujours dans cet ordre : deux visites au même instant s'attendent, sans se bloquer l'une l'autre.
  PERFORM mesure_ajouter(v_jour, 'page', v_page);
  PERFORM mesure_ajouter(v_jour, 'provenance', p_provenance);
  PERFORM mesure_ajouter(v_jour, 'appareil', p_appareil);
  PERFORM mesure_visiteur(v_jour, 'visiteurs', p_empreinte);
END $$;

-- Une ouverture de l'appli.
CREATE OR REPLACE FUNCTION mesure_appli(p_empreinte text, p_version text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp SET lock_timeout = '2s' AS $$
DECLARE v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_flags WHERE key = 'mesure_visites' AND enabled) THEN RETURN; END IF;
  PERFORM mesure_ajouter(v_jour, 'appli_version', p_version);
  PERFORM mesure_ajouter(v_jour, 'appli_ouvertures', '');
  PERFORM mesure_visiteur(v_jour, 'appli_utilisateurs', p_empreinte);
END $$;

-- Accès : serveur uniquement (rôle postgres), comme les autres tables (0003).
ALTER TABLE mesure_compteurs ENABLE ROW LEVEL SECURITY;
ALTER TABLE mesure_cles ENABLE ROW LEVEL SECURITY;
ALTER TABLE mesure_empreintes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mesure_compteurs, mesure_cles, mesure_empreintes FROM anon, authenticated;
REVOKE ALL ON FUNCTION mesure_purger(), mesure_ajouter(date, text, text), mesure_visiteur(date, text, text),
  mesure_page(text, text, text, text), mesure_appli(text, text) FROM PUBLIC, anon, authenticated;

COMMIT;

-- Contrôle :
--   select key, enabled from app_flags where key = 'mesure_visites';   -- true
--   select relname, relrowsecurity from pg_class where relname like 'mesure_%' and relkind = 'r';  -- true partout
--   select jour, genre, cle, nombre from mesure_compteurs order by jour desc, genre, nombre desc limit 40;
