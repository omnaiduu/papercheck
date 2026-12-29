-- Visitors see only public workflows.
ALTER TABLE workflows ADD COLUMN public INTEGER NOT NULL DEFAULT 0;
