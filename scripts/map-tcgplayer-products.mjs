// Links English Pokémon printings that TCGdex left without a TCGplayer product id.
// A printing is linked only when set, card number and card name all match exactly one
// TCGplayer product. Run without --apply to preview, with --validate to measure the
// matcher against printings that already have an id from TCGdex.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const apply = process.argv.includes('--apply');
const validate = process.argv.includes('--validate');
// JP: our card names are Japanese and TCGplayer's are English, so Japanese printings
// match on set code plus card number only.
const language = process.argv.includes('--jp') ? 'JP' : 'EN';
const category = language === 'JP' ? 85 : 3;
const cacheDir = join(tmpdir(), 'vivreplay-tcgcsv-cache');
mkdirSync(cacheDir, { recursive: true });
const wrangler = ['--import', './scripts/sites-env.mjs', './node_modules/wrangler/bin/wrangler.js'];
const d1 = (sql, json = true) => {
  const output = execFileSync('node', [...wrangler, 'd1', 'execute', 'vivreplay', '--remote', '--config', 'wrangler.migrations.json', ...(json ? ['--json'] : []), '--command', sql], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  return json ? JSON.parse(output).flatMap(batch => batch.results ?? []) : output;
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function tcgcsv(path) {
  const file = join(cacheDir, `${category}_` + path.replaceAll('/', '_') + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(`https://tcgcsv.com/tcgplayer/${category}/${path}`, { headers: { 'user-agent': 'VivrePlay catalog sync (vivreplay.com)' }, signal: AbortSignal.timeout(30_000) });
    if (response.ok) { const body = await response.json(); writeFileSync(file, JSON.stringify(body)); await pause(250); return body; }
    await pause(2_000 * (attempt + 1));
  }
  throw new Error(`tcgcsv ${path} failed`);
}

const words = value => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const compact = value => words(value).replace(/ /g, '');
// TCGplayer prefixes group names with a series code ("SM - ", "SWSH01: ", "SV03: ") and
// sometimes appends "Base Set". Strip both so "SWSH01: Sword & Shield Base Set" -> "swordandshield".
const groupKey = name => compact(String(name).replace(/^EX\s+/i, '').replace(/^[A-Za-z0-9 .]{1,12}(?::| -)\s+/, '').replace(/\bbase set\b/i, ''));
// TCGdex and TCGplayer name the promo sets differently.
const setAliases = {
  bwblackstarpromos: 'blackandwhitepromos',
  dpblackstarpromos: 'diamondandpearlpromos',
  xyblackstarpromos: 'xypromos',
  smblackstarpromos: 'smpromos',
  swshblackstarpromos: 'swordandshieldpromocards',
  svblackstarpromos: 'scarletandvioletpromocards',
  svpblackstarpromos: 'scarletandvioletpromocards',
  mepblackstarpromos: 'megaevolutionpromo',
  hgssblackstarpromos: 'hgsspromos',
  nintendoblackstarpromos: 'nintendopromos',
  wizardsblackstarpromos: 'wizardsblackstarpromos',
  sunandmoon: 'sm',
  '30thclassiccollection': '30thcelebrationclassiccollection',
  pokemonrumble: 'rumble',
  hstrainerkitgyarados: 'hgsstrainerkitgyaradosandraichu',
  xytrainerkitbisharp: 'xytrainerkitbisharpandwigglytuff',
  xytrainerkitlatias: 'xytrainerkitlatiasandlatios',
  xytrainerkitlatios: 'xytrainerkitlatiasandlatios',
  xytrainerkitnoivern: 'xytrainerkitsylveonandnoivern',
  xytrainerkitsylveon: 'xytrainerkitsylveonandnoivern',
  xytrainerkitpikachulibre: 'xytrainerkitpikachulibreandsuicune',
  xytrainerkitsuicune: 'xytrainerkitpikachulibreandsuicune',
  xytrainerkitwigglytuff: 'xytrainerkitbisharpandwigglytuff',
  hiddenfatesshinyvault: 'shinyvault',
};
const setKey = name => compact(String(name).replace(/\bbase set\b/i, ''));
// "025/165" -> "25", "TG05" -> "TG5", "SV049" -> "SV49"
const numberKey = value => {
  const token = String(value ?? '').split('/')[0].trim().toUpperCase();
  const match = token.match(/^([A-Z]*)0*(\d+)([A-Z]*)$/);
  return match ? `${match[1]}${match[2]}${match[3]}` : token;
};
// Product names carry suffixes like " - 025/165", " (Secret)" or " (Full Art)".
const productNameKey = name => compact(String(name).replace(/\s+-\s+[A-Z0-9]*\d+\/?[A-Z0-9]*\s*$/i, '').replace(/\s*\([^)]*\)\s*/g, ' '));

const knownIds = new Map();
for (const row of d1("SELECT printing_id, external_id FROM tcg_printing_external_ids WHERE source='tcgplayer'")) knownIds.set(row.printing_id, [...(knownIds.get(row.printing_id) ?? []), String(row.external_id)]);
const printings = d1(`SELECT p.id, p.set_code, p.set_name, json_extract(p.source_payload,'$.localId') AS localId, i.name
  FROM tcg_card_printings p JOIN tcg_card_identities i ON i.id=p.identity_id
  WHERE p.language='${language}' AND p.source_kind='tcgdex' AND i.code NOT LIKE 'OP%'`).map(row => ({ ...row, mapped: knownIds.has(row.id), knownIds: (knownIds.get(row.id) ?? []).join(',') }));
const bySet = new Map();
for (const printing of printings) bySet.set(printing.set_code, [...(bySet.get(printing.set_code) ?? []), printing]);

const groups = (await tcgcsv('groups')).results ?? [];
const groupsByKey = new Map();
const keyOfGroup = group => language === 'JP' ? (String(group.name).match(/^([A-Za-z0-9-]+):/)?.[1]?.toLowerCase() ?? '') : groupKey(group.name);
for (const group of groups) groupsByKey.set(keyOfGroup(group), [...(groupsByKey.get(keyOfGroup(group)) ?? []), group]);

const links = [];
let checked = 0, agreed = 0, disagreed = 0, ambiguous = 0, noMatch = 0;
const unmatchedSets = [];
for (const [setCode, rows] of bySet) {
  const target = validate ? rows.filter(row => row.mapped) : rows.filter(row => !row.mapped);
  if (!target.length) continue;
  const key = language === 'JP' ? String(setCode).toLowerCase() : setKey(rows[0].set_name);
  const candidates = groupsByKey.get(setAliases[key] ?? key) ?? [];
  if (candidates.length !== 1) { unmatchedSets.push({ setCode, name: rows[0].set_name, cards: target.length, groups: candidates.length }); continue; }
  const products = (await tcgcsv(`${candidates[0].groupId}/products`)).results ?? [];
  const index = new Map();
  for (const product of products) {
    const number = product.extendedData?.find(entry => entry.name === 'Number')?.value;
    if (!number) continue;
    const key = language === 'JP' ? numberKey(number) : `${numberKey(number)}|${productNameKey(product.name)}`;
    index.set(key, [...(index.get(key) ?? []), product.productId]);
  }
  for (const row of target) {
    const ids = index.get(language === 'JP' ? numberKey(row.localId) : `${numberKey(row.localId)}|${productNameKey(row.name)}`) ?? [];
    if (ids.length !== 1) { if (ids.length) ambiguous++; else noMatch++; continue; }
    if (validate) {
      checked++;
      if (String(row.knownIds ?? '').split(',').includes(String(ids[0]))) agreed++; else disagreed++;
    } else links.push({ printingId: row.id, productId: String(ids[0]) });
  }
}

const summary = validate
  ? { mode: 'validate', checked, agreed, disagreed, precision: checked ? +(agreed / checked * 100).toFixed(2) : null, ambiguous, noMatch, setsWithoutGroup: unmatchedSets.length }
  : { mode: apply ? 'apply' : 'preview', links: links.length, ambiguous, noMatch, setsWithoutGroup: unmatchedSets.length, unmatchedSetsExample: unmatchedSets.slice(0, 25) };
console.log(JSON.stringify(summary, null, 2));
if (apply && links.length) {
  const quote = value => `'${String(value).replaceAll("'", "''")}'`;
  for (let start = 0; start < links.length; start += 400) {
    const values = links.slice(start, start + 400).map(link => `('tcgplayer',${quote(link.productId)},${quote(link.printingId)},'matched')`).join(',');
    d1(`INSERT OR IGNORE INTO tcg_printing_external_ids (source,external_id,printing_id,variant_type) VALUES ${values}`, false);
  }
  console.log(`Linked ${links.length} printings. Prices follow on the next daily TCGplayer cycle.`);
}
