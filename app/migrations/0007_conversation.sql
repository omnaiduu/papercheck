ALTER TABLE `workflows` ADD `pending_save` text;--> statement-breakpoint
ALTER TABLE `test_cases` ADD `unmarked` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `test_cases` ADD `seen` text DEFAULT '{}' NOT NULL;