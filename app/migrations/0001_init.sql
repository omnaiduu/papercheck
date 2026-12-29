CREATE TABLE workflows (
  id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'draft', version INTEGER NOT NULL DEFAULT 1,
  definition TEXT NOT NULL, email_token TEXT NOT NULL UNIQUE, api_key_hash TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE workflow_versions (
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  definition TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (workflow_id, version));
CREATE TABLE files (
  id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  pages INTEGER, created_at TEXT NOT NULL);
CREATE TABLE runs (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  mode TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', verdict TEXT, reason TEXT,
  expected TEXT, test_case_id TEXT, needs_review INTEGER NOT NULL DEFAULT 0, dedupe_key TEXT,
  result TEXT, review TEXT, explanation TEXT, error TEXT,
  created_at TEXT NOT NULL, finished_at TEXT, duration_ms INTEGER);
CREATE UNIQUE INDEX runs_dedupe ON runs(workflow_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX runs_by_workflow ON runs(workflow_id, mode, created_at DESC);
CREATE TABLE run_files (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, file_id TEXT NOT NULL REFERENCES files(id),
  position INTEGER NOT NULL, document TEXT, PRIMARY KEY (run_id, position));
CREATE TABLE run_steps (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, seq INTEGER NOT NULL, kind TEXT NOT NULL,
  title TEXT NOT NULL, status TEXT NOT NULL, ms INTEGER, detail TEXT, PRIMARY KEY (run_id, seq));
CREATE TABLE test_cases (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, name TEXT NOT NULL,
  expected TEXT NOT NULL, files TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE deliveries (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, action_id TEXT NOT NULL,
  type TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  response TEXT, updated_at TEXT NOT NULL, UNIQUE (run_id, action_id));
CREATE TABLE usage (day TEXT PRIMARY KEY, pages INTEGER NOT NULL DEFAULT 0);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
