-- Pages of a run that were already counted against the daily limit.
ALTER TABLE runs ADD COLUMN pages INTEGER NOT NULL DEFAULT 0;
CREATE INDEX runs_by_test ON runs(test_case_id, created_at DESC) WHERE test_case_id IS NOT NULL;
CREATE INDEX run_files_by_file ON run_files(file_id);
CREATE TABLE login_tries (address TEXT PRIMARY KEY, started_at INTEGER NOT NULL, tries INTEGER NOT NULL);
