CREATE TABLE IF NOT EXISTS notebooks (
  access_hash TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  ciphertext TEXT,
  updated INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS market_snapshots (
  name TEXT PRIMARY KEY,
  received INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pairing_limits (
  bucket TEXT PRIMARY KEY,
  hour INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
