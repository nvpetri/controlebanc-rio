CREATE TABLE `classificacoes` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`internal` integer NOT NULL,
	PRIMARY KEY(`owner`, `id`)
);
--> statement-breakpoint
CREATE TABLE `compromissos` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`bank` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`cents` integer NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`owner`, `id`)
);
