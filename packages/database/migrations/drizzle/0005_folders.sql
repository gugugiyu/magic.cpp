CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '',
	`summary` text DEFAULT '',
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `conversations` ADD `folder_id` text REFERENCES `folders`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX `idx_conv_folder` ON `conversations` (`folder_id`);
