CREATE TABLE IF NOT EXISTS `tcg_printing_external_ids` (
  `source` TEXT NOT NULL,
  `external_id` TEXT NOT NULL,
  `printing_id` TEXT NOT NULL,
  `variant_type` TEXT,
  PRIMARY KEY (`source`, `external_id`, `printing_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `tcg_printing_external_ids_printing` ON `tcg_printing_external_ids` (`printing_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `catalog_price_sync_state` (
  `job` TEXT PRIMARY KEY NOT NULL,
  `cycle` TEXT NOT NULL,
  `observed_at` TEXT NOT NULL,
  `items` TEXT NOT NULL,
  `cursor` INTEGER NOT NULL DEFAULT 0,
  `written` INTEGER NOT NULL DEFAULT 0,
  `last_error` TEXT,
  `updated_at` TEXT NOT NULL
);
