-- A single event per database. No cloud or company database connection.
CREATE TABLE IF NOT EXISTS app_state (
 id INTEGER PRIMARY KEY CHECK (id=1), mode TEXT NOT NULL CHECK(mode IN ('training','production')),
 version INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE TABLE IF NOT EXISTS sessions (
 hash TEXT PRIMARY KEY, person TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL, source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_person ON sessions(person);
CREATE TABLE IF NOT EXISTS invites (
 id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, person TEXT NOT NULL, expires INTEGER NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_states (
 hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, person TEXT, verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS command_receipts (
 actor TEXT NOT NULL, command_id TEXT NOT NULL, digest TEXT NOT NULL, revision INTEGER NOT NULL,
 created_at INTEGER NOT NULL, PRIMARY KEY(actor,command_id)
);
CREATE TABLE IF NOT EXISTS audit (
 id TEXT PRIMARY KEY, actor TEXT NOT NULL, type TEXT NOT NULL, target TEXT NOT NULL,
 at TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))
);
PRAGMA user_version=1;
CREATE TABLE IF NOT EXISTS personal_codes (
 person TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL
);
