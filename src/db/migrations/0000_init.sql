CREATE TABLE `dictionary` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `vocabulary` (
	`id` text PRIMARY KEY NOT NULL,
	`dictionary_id` text NOT NULL,
	`hebrew` text NOT NULL,
	`english` text NOT NULL,
	`hebrew_normalized` text NOT NULL,
	`english_normalized` text NOT NULL,
	`example_hebrew` text,
	`example_english` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`dictionary_id`) REFERENCES `dictionary`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `vocabulary_dictionary_id_idx` ON `vocabulary` (`dictionary_id`);--> statement-breakpoint
CREATE INDEX `vocabulary_hebrew_normalized_idx` ON `vocabulary` (`dictionary_id`,`hebrew_normalized`);--> statement-breakpoint
CREATE INDEX `vocabulary_english_normalized_idx` ON `vocabulary` (`dictionary_id`,`english_normalized`);