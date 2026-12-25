CREATE TABLE `peers` (
	`sheet` text NOT NULL,
	`peer` text NOT NULL,
	`state` text NOT NULL,
	`seen` integer NOT NULL,
	PRIMARY KEY(`sheet`, `peer`),
	FOREIGN KEY (`sheet`) REFERENCES `sheets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `peer_seen` ON `peers` (`sheet`,`seen`);--> statement-breakpoint
CREATE TABLE `sheets` (
	`id` text PRIMARY KEY NOT NULL,
	`rev` integer NOT NULL,
	`cipher` text NOT NULL,
	`owner` text NOT NULL,
	`modified` integer NOT NULL
);
