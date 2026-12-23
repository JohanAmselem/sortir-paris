-- 0015 · « On y va ? » à plusieurs choix, alertes sur une recherche, fin d'expo, « Tu y es allé ? » (23/12/2026)
--
-- 1. event_polls / event_poll_options / event_poll_replies : 2 ou 3 sorties dans un lien, réponses sans compte.
-- 2. saved_searches : recherche suivie (« jazz à moins de 20 € »).
-- 3. outing_feedback : « Tu y es allé ? » (adoré / j'y étais / pas allé).
-- 4. alert_settings : deux réglages de plus ; alert_deliveries.kind accepte 'search' et 'ending'.
-- 5. app_flags 'alerts_ending' : ÉTEINT. Aucun rappel de fin d'expo ne part tant qu'on ne l'allume pas.
--
-- Additive et rejouable : aucune donnée existante n'est modifiée ni supprimée.
-- À appliquer AVANT de déployer le code. Retour arrière : 0015_plusieurs_choix_et_recherches_RETOUR_ARRIERE.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS event_polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 12 AND 40),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host_name text NOT NULL CHECK (char_length(host_name) BETWEEN 1 AND 40),
  -- Les sorties proposées, triées : redemander les mêmes redonne le même lien.
  events_key text NOT NULL CHECK (char_length(events_key) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, events_key)
);

CREATE TABLE IF NOT EXISTS event_poll_options (
  poll_id uuid NOT NULL REFERENCES event_polls(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 2),
  PRIMARY KEY (poll_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_event_poll_options_event ON event_poll_options (event_id);

CREATE TABLE IF NOT EXISTS event_poll_replies (
  poll_id uuid NOT NULL REFERENCES event_polls(id) ON DELETE CASCADE,
  -- Clé aléatoire gardée dans le navigateur de l'invité : lui seul peut changer sa réponse.
  reply_key text NOT NULL CHECK (char_length(reply_key) BETWEEN 16 AND 64),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  -- {"<id de la sortie>": "yes" | "maybe" | "no"}
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (poll_id, reply_key)
);

CREATE TABLE IF NOT EXISTS saved_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  -- Paramètres de l'Agenda, sans date ni position (« q=jazz&max=20 »).
  params text NOT NULL CHECK (char_length(params) BETWEEN 1 AND 400),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_sent_at timestamptz NULL,
  UNIQUE (user_id, params)
);

CREATE TABLE IF NOT EXISTS outing_feedback (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  answer text NOT NULL CHECK (answer IN ('loved', 'went', 'missed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_outing_feedback_event ON outing_feedback (event_id);

ALTER TABLE alert_settings ADD COLUMN IF NOT EXISTS notify_search boolean NOT NULL DEFAULT true;
ALTER TABLE alert_settings ADD COLUMN IF NOT EXISTS notify_ending boolean NOT NULL DEFAULT true;

-- La liste des alertes possibles s'allonge ; les anciennes valeurs restent valables.
ALTER TABLE alert_deliveries DROP CONSTRAINT IF EXISTS alert_deliveries_kind_check;
ALTER TABLE alert_deliveries ADD CONSTRAINT alert_deliveries_kind_check
  CHECK (kind IN ('new_date', 'on_sale', 'reminder', 'search', 'ending'));

INSERT INTO app_flags (key, enabled) VALUES ('alerts_ending', false) ON CONFLICT (key) DO NOTHING;

-- Accès : serveur uniquement (rôle postgres), comme les autres tables membres (0003).
ALTER TABLE event_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_poll_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE outing_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON event_polls, event_poll_options, event_poll_replies, saved_searches, outing_feedback FROM anon, authenticated;

COMMIT;

-- Contrôle :
--   select key, enabled from app_flags;   -- alerts_ending = false
--   select relname, relrowsecurity from pg_class where relname in
--     ('event_polls','event_poll_options','event_poll_replies','saved_searches','outing_feedback');  -- true partout
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'alert_deliveries_kind_check';
