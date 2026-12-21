-- Tables the Auth code reads and writes with raw SQL but that no earlier migration created.
-- Without them the code logged an error and carried on, so logout never invalidated
-- access tokens and login attempts, trusted devices and session alerts were never stored.

-- Access tokens that were revoked (for example at logout) before they expire.
CREATE TABLE IF NOT EXISTS token_blacklist (
  id         VARCHAR(32) PRIMARY KEY,
  token_id   VARCHAR(255) NOT NULL UNIQUE,
  reason     VARCHAR(100),
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_token_blacklist_expires ON token_blacklist(expires_at);

-- Failed login attempts, used for brute-force protection.
CREATE TABLE IF NOT EXISTS login_attempts (
  id           VARCHAR(32) PRIMARY KEY,
  identifier   VARCHAR(255) NOT NULL,
  ip_address   VARCHAR(64),
  attempted_at TIMESTAMP NOT NULL DEFAULT NOW(),
  success      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_identifier ON login_attempts(identifier, attempted_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_attempted_at ON login_attempts(attempted_at);

-- Devices a user chose to trust.
CREATE TABLE IF NOT EXISTS trusted_devices (
  id           VARCHAR(32) PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_hash  VARCHAR(128) NOT NULL,
  device_info  JSONB,
  ip_address   VARCHAR(64),
  expires_at   TIMESTAMP NOT NULL,
  is_trusted   BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMP DEFAULT NOW(),
  created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_hash)
);
CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id);

-- Per-session audit trail.
CREATE TABLE IF NOT EXISTS session_activity (
  id         VARCHAR(32) PRIMARY KEY,
  session_id VARCHAR(64) NOT NULL,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action     VARCHAR(50) NOT NULL,
  ip_address VARCHAR(64),
  user_agent TEXT,
  timestamp  TIMESTAMP NOT NULL DEFAULT NOW(),
  metadata   JSONB
);
CREATE INDEX IF NOT EXISTS idx_session_activity_user ON session_activity(user_id, timestamp DESC);

-- Security alerts raised for a session (new device, location change, ...).
CREATE TABLE IF NOT EXISTS session_alerts (
  id         VARCHAR(32) PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id VARCHAR(64),
  type       VARCHAR(50) NOT NULL,
  severity   VARCHAR(20) NOT NULL,
  details    JSONB,
  ip_address VARCHAR(64),
  timestamp  TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_session_alerts_user ON session_alerts(user_id, timestamp DESC);

-- API key rotation tracking.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS last_rotated_at TIMESTAMP;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS rotation_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS revoked_reason VARCHAR(100);
