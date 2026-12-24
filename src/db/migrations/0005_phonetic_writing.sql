CREATE TABLE `accepted_spelling` (
	`vocabulary_id` text NOT NULL,
	`target_key` text NOT NULL,
	`spelling_key` text NOT NULL,
	`spelling` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`vocabulary_id`, `target_key`, `spelling_key`),
	FOREIGN KEY (`vocabulary_id`) REFERENCES `vocabulary`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `attempt` ADD `answer` text;--> statement-breakpoint
ALTER TABLE `attempt` ADD `corrected_at` integer;--> statement-breakpoint
ALTER TABLE `session_item` ADD `prompt` text;--> statement-breakpoint
ALTER TABLE `session_item` ADD `target` text;