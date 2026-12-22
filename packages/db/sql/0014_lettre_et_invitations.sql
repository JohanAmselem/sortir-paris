-- 0014 · La lettre Paname, « On y va ? », agenda synchronisé (22/12/2026)
--
-- 1. newsletter_subscribers : goûts, quartiers, budget, preuve de l'accord, pause,
--    lien de gestion sans mot de passe (manage_token), motif d'arrêt.
-- 2. newsletter_deliveries : journal des lettres. Clé (abonné, numéro) : jamais deux fois la même.
-- 3. user_preferences : styles de musique et budget (mêmes goûts pour la lettre et « Pour toi »).
-- 4. event_invites / event_invite_replies : « On y va ? » (réponses sans compte, prénom seulement).
-- 5. calendar_feeds : adresse secrète de l'agenda d'un membre.
-- 6. app_flags : interrupteurs. La lettre est ÉTEINTE tant qu'on ne l'allume pas.
-- 7. Protection par ligne sur les tables de sauvegarde de novembre.
--
-- Additive et rejouable : aucune donnée existante n'est modifiée ni supprimée.
-- À appliquer AVANT de déployer le code. Retour arrière : 0014_lettre_et_invitations_RETOUR_ARRIERE.sql

BEGIN;

ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS user_id uuid NULL REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS categories text[] NOT NULL DEFAULT '{}';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS genres text[] NOT NULL DEFAULT '{}';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS family boolean NOT NULL DEFAULT false;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS zones text[] NOT NULL DEFAULT '{}';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS budget text NOT NULL DEFAULT 'any';
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS consent_at timestamptz NULL;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS consent_text text NULL;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS paused_until timestamptz NULL;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS stopped_reason text NULL;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS stopped_at timestamptz NULL;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS manage_token text NOT NULL
  DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_manage_token_key ON newsletter_subscribers (manage_token);
CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_user ON newsletter_subscribers (user_id);
DO $$ BEGIN
  ALTER TABLE newsletter_subscribers ADD CONSTRAINT newsletter_subscribers_budget_check CHECK (budget IN ('any', '20', 'free'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE newsletter_subscribers ADD CONSTRAINT newsletter_subscribers_stopped_check
    CHECK (stopped_reason IS NULL OR stopped_reason IN ('member', 'bounce', 'complaint'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS newsletter_deliveries (
  subscriber_id uuid NOT NULL REFERENCES newsletter_subscribers(id) ON DELETE CASCADE,
  -- Jeudi de la lettre (date de Paris).
  issue date NOT NULL,
  -- 'reserved' : pris par un envoi en cours ; jamais renvoyé automatiquement (au pire une lettre manque, jamais deux).
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'sent', 'failed', 'skipped')),
  event_ids uuid[] NOT NULL DEFAULT '{}',
  message_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL,
  PRIMARY KEY (subscriber_id, issue)
);
CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_issue ON newsletter_deliveries (issue, status);

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS genres text[] NOT NULL DEFAULT '{}';
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS budget text NOT NULL DEFAULT 'any';
DO $$ BEGIN
  ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_budget_check CHECK (budget IN ('any', '20', 'free'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS event_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 12 AND 40),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host_name text NOT NULL CHECK (char_length(host_name) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_event_invites_event ON event_invites (event_id);

CREATE TABLE IF NOT EXISTS event_invite_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id uuid NOT NULL REFERENCES event_invites(id) ON DELETE CASCADE,
  -- Clé aléatoire gardée dans le navigateur de l'invité : lui seul peut changer sa réponse.
  reply_key text NOT NULL CHECK (char_length(reply_key) BETWEEN 16 AND 64),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  answer text NOT NULL CHECK (answer IN ('yes', 'maybe', 'no')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invite_id, reply_key)
);

CREATE TABLE IF NOT EXISTS calendar_feeds (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 32 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_flags (key, enabled) VALUES ('letter', false) ON CONFLICT (key) DO NOTHING;

-- Accès : serveur uniquement (rôle postgres), comme les autres tables membres (0003).
ALTER TABLE newsletter_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_invite_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON newsletter_deliveries, event_invites, event_invite_replies, calendar_feeds, app_flags FROM anon, authenticated;

-- Toute table publique restée sans protection par ligne (sauvegardes de novembre).
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.oid::regclass AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.name);
  END LOOP;
END $$;

COMMIT;

-- Contrôle :
--   select key, enabled from app_flags;                       -- letter = false
--   select count(*) from newsletter_subscribers where manage_token is null;  -- 0
--   select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
--     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;  -- aucune ligne
