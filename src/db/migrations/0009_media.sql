CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`dictionary_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`file_name` text NOT NULL,
	`bytes` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`language` text NOT NULL,
	`status` text NOT NULL,
	`transcribed_ms` integer NOT NULL,
	`model` text,
	`position_ms` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`dictionary_id`) REFERENCES `dictionary`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_dictionary_idx` ON `media` (`dictionary_id`);--> statement-breakpoint
CREATE TABLE `transcript_annotation` (
	`media_id` text NOT NULL,
	`segment_id` text NOT NULL,
	`token` integer NOT NULL,
	`kind` text NOT NULL,
	`original` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`media_id`, `segment_id`, `token`, `kind`),
	FOREIGN KEY (`media_id`,`segment_id`) REFERENCES `transcript_segment`(`media_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `transcript_segment` (
	`media_id` text NOT NULL,
	`id` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`text` text NOT NULL,
	`recognized` text,
	PRIMARY KEY(`media_id`, `id`),
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `transcript_segment_order_idx` ON `transcript_segment` (`media_id`,`start_ms`);--> statement-breakpoint
CREATE TABLE `vocabulary_source` (
	`vocabulary_id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	FOREIGN KEY (`vocabulary_id`) REFERENCES `vocabulary`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vocabulary_source_media_idx` ON `vocabulary_source` (`media_id`);