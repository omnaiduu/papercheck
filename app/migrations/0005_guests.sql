-- Visitors who use the demo without signing in. `guest` is the SHA-256 of the id in their cookie, null for the owner.
ALTER TABLE workflows ADD COLUMN guest TEXT;
-- Who sent the papers.
ALTER TABLE runs ADD COLUMN guest TEXT;
-- Whose limits a run counts in, as JSON {guest, network}. Also set on public runs of sample papers. Emptied after a day.
ALTER TABLE runs ADD COLUMN counted TEXT;
CREATE INDEX workflows_by_guest ON workflows(guest, created_at) WHERE guest IS NOT NULL;
CREATE INDEX runs_by_guest ON runs(guest, created_at) WHERE guest IS NOT NULL;
-- A guest's own key and email address for a workflow. `counted` is the JSON for their limits.
CREATE TABLE guest_access (
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, guest TEXT NOT NULL, counted TEXT NOT NULL,
  api_key_hash TEXT UNIQUE, email_token TEXT UNIQUE, created_at TEXT NOT NULL, PRIMARY KEY (workflow_id, guest));
CREATE TABLE day_use (
  day TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, used REAL NOT NULL, PRIMARY KEY (day, kind, who));
-- Files that R2 still has to delete. The database has forgotten them already.
CREATE TABLE trash (id TEXT PRIMARY KEY);
-- What became of the last emails from approved senders and to guests. No address, no file name, no text.
CREATE TABLE emails (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, guest TEXT,
  run_id TEXT REFERENCES runs(id) ON DELETE CASCADE, reason TEXT,
  reply TEXT, attempts INTEGER NOT NULL DEFAULT 0, response TEXT, created_at TEXT NOT NULL);
CREATE INDEX emails_by_time ON emails(created_at);
CREATE TABLE email_counts (reason TEXT PRIMARY KEY, count INTEGER NOT NULL, last_at TEXT NOT NULL);
