UPDATE `tcg_card_identities`
SET
  `name` = replace(`name`, '—', ' - '),
  `effect_text` = replace(`effect_text`, '—', ' - ')
WHERE instr(`name`, '—') > 0 OR instr(`effect_text`, '—') > 0;
--> statement-breakpoint
UPDATE `tcg_card_localizations`
SET
  `name` = replace(`name`, '—', ' - '),
  `effect_text` = replace(`effect_text`, '—', ' - ')
WHERE instr(`name`, '—') > 0 OR instr(`effect_text`, '—') > 0;
