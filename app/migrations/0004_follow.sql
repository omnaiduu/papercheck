-- A run started by another run, and the workflows that ran before it in the chain (JSON list of ids).
ALTER TABLE runs ADD COLUMN started_by TEXT REFERENCES runs(id) ON DELETE SET NULL;
ALTER TABLE runs ADD COLUMN chain TEXT NOT NULL DEFAULT '[]';
CREATE INDEX runs_by_starter ON runs(started_by) WHERE started_by IS NOT NULL;
-- When "Run all" was pressed. Tests run together are one round.
ALTER TABLE runs ADD COLUMN test_round TEXT;
CREATE INDEX runs_by_round ON runs(workflow_id, test_round) WHERE test_round IS NOT NULL;
-- The start of what a webhook address answered.
ALTER TABLE deliveries ADD COLUMN reply TEXT;
