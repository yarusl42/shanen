CREATE TABLE `reader_annotation` (
	`document_id` text NOT NULL,
	`block_id` text NOT NULL,
	`token` integer NOT NULL,
	`kind` text NOT NULL,
	`original` text NOT NULL,
	`value` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`document_id`, `block_id`, `token`, `kind`),
	FOREIGN KEY (`document_id`) REFERENCES `reader_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reader_block` (
	`document_id` text NOT NULL,
	`id` text NOT NULL,
	`section` integer NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`level` integer,
	`marker` text,
	`text` text NOT NULL,
	`direction` text NOT NULL,
	`styles` text NOT NULL,
	`asset` text,
	`source` text,
	PRIMARY KEY(`document_id`, `id`),
	FOREIGN KEY (`document_id`) REFERENCES `reader_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reader_block_order_idx` ON `reader_block` (`document_id`,`section`,`position`);--> statement-breakpoint
CREATE TABLE `reader_document` (
	`id` text PRIMARY KEY NOT NULL,
	`dictionary_id` text NOT NULL,
	`title` text NOT NULL,
	`format` text NOT NULL,
	`file_name` text NOT NULL,
	`warnings` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`dictionary_id`) REFERENCES `dictionary`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reader_document_dictionary_idx` ON `reader_document` (`dictionary_id`);--> statement-breakpoint
CREATE TABLE `reader_page` (
	`document_id` text NOT NULL,
	`page` integer NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`draft` text,
	PRIMARY KEY(`document_id`, `page`),
	FOREIGN KEY (`document_id`) REFERENCES `reader_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reader_state` (
	`document_id` text PRIMARY KEY NOT NULL,
	`block_id` text NOT NULL,
	`section` integer NOT NULL,
	`token` integer NOT NULL,
	`offset` real NOT NULL,
	`progress` real NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `reader_document`(`id`) ON UPDATE no action ON DELETE cascade
);
