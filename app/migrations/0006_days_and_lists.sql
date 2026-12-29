-- The day that a rule takes for "today", and the time zone it was worked out in. Both stay with the run.
-- Null on older runs: they used the UTC day of created_at.
ALTER TABLE runs ADD COLUMN today TEXT;
ALTER TABLE runs ADD COLUMN time_zone TEXT;
-- The lists that every page asks for. Without these they read the whole table each time.
CREATE INDEX runs_waiting ON runs(created_at DESC, id) WHERE needs_review = 1;
CREATE INDEX runs_by_time ON runs(workflow_id, created_at DESC, id);
-- As before, with the id: otherwise the one above looks cheaper, and one kind of run is searched among all.
DROP INDEX runs_by_workflow;
CREATE INDEX runs_by_workflow ON runs(workflow_id, mode, created_at DESC, id);
CREATE INDEX tests_by_workflow ON test_cases(workflow_id, created_at);
-- Runs that nobody started yet.
CREATE INDEX runs_queued ON runs(created_at) WHERE status = 'queued';
