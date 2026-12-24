CREATE TABLE `attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`session_item_id` text NOT NULL,
	`number` integer NOT NULL,
	`outcome` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_item_id`) REFERENCES `session_item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attempt_unique_idx` ON `attempt` (`session_item_id`,`number`);--> statement-breakpoint
CREATE TABLE `review_event` (
	`id` text PRIMARY KEY NOT NULL,
	`vocabulary_id` text NOT NULL,
	`mode` text NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`result` text NOT NULL,
	`old_stage` integer NOT NULL,
	`new_stage` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`vocabulary_id`) REFERENCES `vocabulary`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `training_session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `review_event_vocabulary_idx` ON `review_event` (`vocabulary_id`,`mode`);--> statement-breakpoint
CREATE TABLE `review_state` (
	`vocabulary_id` text NOT NULL,
	`mode` text NOT NULL,
	`stage` integer NOT NULL,
	`next_review_at` integer NOT NULL,
	`last_reviewed_at` integer NOT NULL,
	PRIMARY KEY(`vocabulary_id`, `mode`),
	FOREIGN KEY (`vocabulary_id`) REFERENCES `vocabulary`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `review_state_due_idx` ON `review_state` (`mode`,`next_review_at`);--> statement-breakpoint
CREATE TABLE `session_item` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`vocabulary_id` text NOT NULL,
	`mode` text NOT NULL,
	`position` real NOT NULL,
	`status` text NOT NULL,
	`first_outcome` text,
	`attempts` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `training_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vocabulary_id`) REFERENCES `vocabulary`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_item_unique_idx` ON `session_item` (`session_id`,`vocabulary_id`,`mode`);--> statement-breakpoint
CREATE INDEX `session_item_vocabulary_idx` ON `session_item` (`vocabulary_id`);--> statement-breakpoint
CREATE TABLE `training_session` (
	`id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`active_ms` integer NOT NULL,
	`last_activity_at` integer NOT NULL
);
