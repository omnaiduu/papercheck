ALTER TABLE `workflows` ADD `pending_save` text;--> statement-breakpoint
ALTER TABLE `test_cases` ADD `seen` text DEFAULT '{}' NOT NULL;