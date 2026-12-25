ALTER TABLE `vocabulary` ADD `example_origin` text;--> statement-breakpoint
ALTER TABLE `vocabulary` ADD `example_version` text;--> statement-breakpoint
UPDATE `vocabulary` SET `example_origin` = 'manual' WHERE `example_hebrew` IS NOT NULL;
