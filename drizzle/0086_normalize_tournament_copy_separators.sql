UPDATE `tournament_events`
SET `name` = replace(replace(`name`, '—', '-'), '·', ',')
WHERE instr(`name`, '—') > 0 OR instr(`name`, '·') > 0;
--> statement-breakpoint
UPDATE `tournament_match_summaries`
SET
  `round` = replace(replace(`round`, '—', '-'), ' · ', ', '),
  `summary` = replace(replace(`summary`, '—', '-'), ' · ', ', '),
  `source_name` = replace(replace(`source_name`, '—', '-'), ' · ', ', ')
WHERE instr(`round`, '—') > 0 OR instr(`round`, '·') > 0
  OR instr(`summary`, '—') > 0 OR instr(`summary`, '·') > 0
  OR instr(`source_name`, '—') > 0 OR instr(`source_name`, '·') > 0;
