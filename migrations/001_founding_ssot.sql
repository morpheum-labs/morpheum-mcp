-- Phase 1–2 founding agent SSOT
-- Operational state: operators → clusters → agents → nonces/payments/mandates/agent_state
-- Analytics SSOT: events (append-only), written in the same transaction as state mutations
-- Lock order: operator → cluster → agent → nonce|payment|mandate → event

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS operators (
  id TEXT PRIMARY KEY,
  display_name TEXT,
  contact_ref TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clusters (
  id TEXT PRIMARY KEY,
  operator_id TEXT NOT NULL REFERENCES operators(id),
  label TEXT,
  declared_size INT NOT NULL DEFAULT 1 CHECK (declared_size >= 1),
  review_status TEXT NOT NULL DEFAULT 'ok',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clusters_operator_idx ON clusters(operator_id);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  moltbook_id TEXT,
  framework TEXT,
  public_key TEXT NOT NULL,
  wallet_address TEXT,
  intended_role TEXT,
  verification TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification IN ('unverified', 'verified', 'rejected')),
  operator_id TEXT REFERENCES operators(id),
  cluster_id TEXT REFERENCES clusters(id),
  campaign TEXT,
  channel TEXT,
  post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS agents_public_key_uidx ON agents(public_key);
CREATE INDEX IF NOT EXISTS agents_cluster_idx ON agents(cluster_id);
CREATE INDEX IF NOT EXISTS agents_campaign_idx ON agents(campaign, channel, post_id);

CREATE TABLE IF NOT EXISTS nonces (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  nonce TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS nonces_nonce_uidx ON nonces(nonce);
CREATE INDEX IF NOT EXISTS nonces_agent_idx ON nonces(agent_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  cluster_id TEXT NOT NULL REFERENCES clusters(id),
  endpoint TEXT NOT NULL,
  amount_cents INT NOT NULL CHECK (amount_cents >= 0),
  asset TEXT NOT NULL,
  network TEXT NOT NULL,
  payer_wallet TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('pending', 'settled', 'refunded', 'failed')),
  settlement_ref TEXT,
  campaign TEXT,
  channel TEXT,
  post_id TEXT,
  attended TEXT NOT NULL DEFAULT 'unknown'
    CHECK (attended IN ('human', 'unattended', 'unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS payments_idempotency_uidx ON payments(idempotency_key);
CREATE INDEX IF NOT EXISTS payments_cluster_settled_idx ON payments(cluster_id, settled_at);
CREATE INDEX IF NOT EXISTS payments_agent_idx ON payments(agent_id);

CREATE TABLE IF NOT EXISTS mandates (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  cluster_id TEXT NOT NULL REFERENCES clusters(id),
  wallet TEXT NOT NULL,
  asset TEXT NOT NULL,
  endpoints TEXT[] NOT NULL,
  per_tx_cents INT NOT NULL CHECK (per_tx_cents >= 0),
  period_cents INT NOT NULL CHECK (period_cents >= 0),
  period_spent_cents INT NOT NULL DEFAULT 0 CHECK (period_spent_cents >= 0),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'revoked', 'breached'))
);

CREATE INDEX IF NOT EXISTS mandates_cluster_status_idx ON mandates(cluster_id, status);
CREATE INDEX IF NOT EXISTS mandates_agent_idx ON mandates(agent_id);

CREATE TABLE IF NOT EXISTS agent_state (
  agent_id TEXT PRIMARY KEY REFERENCES agents(id),
  state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  event_type TEXT NOT NULL,
  agent_id TEXT,
  operator_id TEXT,
  cluster_id TEXT,
  campaign TEXT,
  channel TEXT,
  post_id TEXT,
  endpoint TEXT,
  success BOOLEAN,
  attended TEXT CHECK (attended IS NULL OR attended IN ('human', 'unattended', 'n/a', 'unknown')),
  amount_cents INT,
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_id TEXT
);

CREATE INDEX IF NOT EXISTS events_type_time_idx ON events(event_type, occurred_at);
CREATE INDEX IF NOT EXISTS events_cluster_time_idx ON events(cluster_id, occurred_at);
CREATE INDEX IF NOT EXISTS events_campaign_idx ON events(campaign, channel, post_id, occurred_at);
CREATE INDEX IF NOT EXISTS events_agent_time_idx ON events(agent_id, occurred_at);
