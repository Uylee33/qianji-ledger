CREATE TABLE `ledgers` (
	`user_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`book_json` text NOT NULL,
	`updated_at` text NOT NULL
);
