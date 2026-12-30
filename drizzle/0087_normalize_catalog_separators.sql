UPDATE `card_printings`
SET `variant` = replace(`variant`, ' · ', ' - ')
WHERE instr(`variant`, '·') > 0;
--> statement-breakpoint
UPDATE `tcg_card_printings`
SET `variant` = replace(`variant`, ' · ', ' - ')
WHERE instr(`variant`, '·') > 0;
--> statement-breakpoint
UPDATE `tcg_card_localizations`
SET `traits_text` = replace(`traits_text`, ' · ', ', ')
WHERE instr(`traits_text`, '·') > 0;
--> statement-breakpoint
UPDATE `tournament_events`
SET `format` = replace(`format`, ' · ', ' - ')
WHERE instr(`format`, '·') > 0;
--> statement-breakpoint
UPDATE `tournament_match_summaries`
SET
  `archetype_one` = replace(`archetype_one`, ' · ', ' - '),
  `archetype_two` = replace(`archetype_two`, ' · ', ' - ')
WHERE instr(`archetype_one`, '·') > 0 OR instr(`archetype_two`, '·') > 0;
--> statement-breakpoint
UPDATE `ai_coach_requests`
SET `response_text` = replace(replace(`response_text`, ' — ', ' - '), '—', ' - ')
WHERE instr(`response_text`, '—') > 0;
