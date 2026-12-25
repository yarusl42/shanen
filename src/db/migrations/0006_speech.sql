CREATE TABLE `audio_asset` (
	`key` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`voice` text NOT NULL,
	`file_name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audio_request` (
	`key` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`voice` text NOT NULL,
	`status` text NOT NULL,
	`problem` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `speech_usage` (
	`month` text PRIMARY KEY NOT NULL,
	`requests` integer NOT NULL,
	`characters` integer NOT NULL
);
