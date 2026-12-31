// Daily reference-price sync, run in small slices from the 15-minute cron.
// Each job starts a new cycle once per UTC day, then advances a cursor so a
// single invocation never does more than a few upstream requests.
type Db = D1Database;
type State = { job: string; cycle: string; observed_at: string; items: string; cursor: number; written: number; last_error?: string | null };
type JobResult = { job: string; cycle: string; processed: number; cursor: number; total: number; written: number; done: boolean; error?: string };

const YUYUTEI_ENDPOINT = 'https://api.parse.bot/scraper/1d31f593-ebaf-4791-a047-2c9751946cee/get_all_cards';
const TCGCSV = 'https://tcgcsv.com/tcgplayer';
// TCGplayer category ids: 3 is Pokémon (English), 85 is Pokémon Japan.
const POKEMON_CATEGORY = { EN: 3, JP: 85 } as const;
const USER_AGENT = 'VivrePlay price sync (vivreplay.com)';

export async function stableId(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const normalize = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

async function runStatements(db: Db, statements: D1PreparedStatement[]) {
  for (let start = 0; start < statements.length; start += 50) await db.batch(statements.slice(start, start + 50));
}

async function fetchJson(url: string, init: RequestInit = {}) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, { ...init, headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
    if (response.ok) return response.json() as Promise<unknown>;
    lastStatus = response.status;
    if (response.status !== 429 && response.status < 500) break;
    await new Promise(resolve => setTimeout(resolve, 1_500 * (attempt + 1)));
  }
  throw new Error(`${new URL(url).hostname} returned ${lastStatus}`);
}

// ---------- Yuyutei (Japanese One Piece) ----------

type OnePiecePrinting = { id: string; printing_code: string | null; variant: string | null; set_code: string; release_date: string | null; identity_code: string };
type YuyuteiCard = { card_code?: unknown; card_name?: unknown; price?: unknown; card_url?: unknown; version?: unknown };

export function yuyuteiVersion(setCode: string) {
  const value = normalize(setCode);
  if (value === 'P') return 'p';
  if (value === 'OP15EB04') return 'op15';
  if (value === 'OP14EB04') return 'op14';
  const match = value.match(/^(OP|EB|ST|PRB)0*(\d+)$/);
  return match ? `${match[1]!.toLowerCase()}${String(Number(match[2])).padStart(2, '0')}` : null;
}
const isStandardPrinting = (printing: OnePiecePrinting) => /^(standard|base)$/i.test(printing.variant ?? 'standard')
  && (!printing.printing_code || normalize(printing.printing_code) === normalize(printing.identity_code));
const isParallelListing = (card: YuyuteiCard) => /パラレル|parallel|alternate|alt\s*art|sp\b|manga/i.test(String(card.card_name ?? ''));
const parallelOrder = (printing: OnePiecePrinting) => Number(printing.printing_code?.match(/_p(\d+)$/i)?.[1] ?? 999);

/** Matches Yuyutei listings to printings. Same rules as scripts/sync-yuyutei-prices-d1.mjs. */
export function mapYuyuteiPrices(catalog: OnePiecePrinting[], cards: YuyuteiCard[]) {
  const byIdentitySet = new Map<string, OnePiecePrinting[]>();
  const byIdentity = new Map<string, OnePiecePrinting[]>();
  for (const printing of catalog) {
    const key = `${normalize(printing.identity_code)}|${normalize(printing.set_code)}`;
    byIdentitySet.set(key, [...(byIdentitySet.get(key) ?? []), printing]);
    const identity = normalize(printing.identity_code);
    byIdentity.set(identity, [...(byIdentity.get(identity) ?? []), printing]);
  }
  const grouped = new Map<string, YuyuteiCard[]>();
  for (const card of cards) {
    const code = normalize(card.card_code).replace(/(\d{3})P\d+$/, '$1');
    const version = normalize(card.version);
    const amount = Number(card.price);
    if (!code || !version || !Number.isFinite(amount) || amount < 0 || !String(card.card_url ?? '').startsWith('https://yuyu-tei.jp/')) continue;
    const key = `${version}|${code}`;
    grouped.set(key, [...(grouped.get(key) ?? []), card]);
  }
  const matches = new Map<string, YuyuteiCard>();
  for (const [key, listings] of grouped) {
    const [version, code] = key.split('|') as [string, string];
    let printings = byIdentitySet.get(`${code}|${version}`) ?? [];
    if (!printings.length) {
      const identityPrintings = byIdentity.get(code) ?? [];
      if (new Set(identityPrintings.map(printing => normalize(printing.set_code))).size === 1) printings = identityPrintings;
    }
    const standard = printings.find(isStandardPrinting);
    const alternates = printings.filter(printing => !isStandardPrinting(printing)).sort((a, b) => parallelOrder(a) - parallelOrder(b));
    const sourceStandard = listings.find(card => !isParallelListing(card));
    if (sourceStandard && standard) matches.set(standard.id, sourceStandard);
    listings.filter(isParallelListing).forEach((card, index) => { const printing = alternates[index]; if (printing) matches.set(printing.id, card); });
  }
  return matches;
}

async function onePieceCatalog(db: Db) {
  return (await db.prepare(`SELECT p.id,p.printing_code,p.variant,p.set_code,COALESCE(p.release_date,s.release_date) AS release_date,i.code AS identity_code
    FROM tcg_card_printings p JOIN tcg_card_identities i ON i.id=p.identity_id JOIN tcg_games g ON g.id=i.game_id LEFT JOIN tcg_sets s ON s.id=p.set_id
    WHERE g.slug='one-piece' AND p.language='JP'`).all<OnePiecePrinting>()).results;
}

async function yuyuteiItems(db: Db, today: string) {
  const versions = new Set<string>();
  for (const printing of await onePieceCatalog(db)) {
    if (printing.release_date && printing.release_date > today) continue;
    const version = yuyuteiVersion(printing.set_code);
    if (version) versions.add(version);
  }
  return [...versions].sort();
}

async function fetchYuyuteiVersion(version: string, apiKey: string) {
  const cards: YuyuteiCard[] = [];
  let total = Infinity;
  for (let page = 1; cards.length < total && page <= 20; page++) {
    const body = await fetchJson(`${YUYUTEI_ENDPOINT}?${new URLSearchParams({ version, page: String(page) })}`, { headers: { 'X-API-Key': apiKey } }) as { data?: { cards?: YuyuteiCard[]; total_results?: number }; cards?: YuyuteiCard[]; total_results?: number };
    const data = body.data ?? body;
    const pageCards = Array.isArray(data.cards) ? data.cards : [];
    total = Number(data.total_results ?? pageCards.length);
    cards.push(...pageCards);
    if (!pageCards.length) break;
  }
  if (cards.length < total) throw new Error(`Yuyutei returned ${cards.length} of ${total} listings for ${version}`);
  return cards.map(card => ({ ...card, version: card.version ?? version }));
}

async function processYuyutei(db: Db, versions: string[], observedAt: string, apiKey: string) {
  const settled = await Promise.allSettled(versions.map(version => fetchYuyuteiVersion(version, apiKey)));
  const cards = settled.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  const failed = settled.flatMap((result, index) => result.status === 'rejected' ? [`${versions[index]}: ${result.reason instanceof Error ? result.reason.message : 'failed'}`] : []);
  const matches = mapYuyuteiPrices(await onePieceCatalog(db), cards);
  const statements: D1PreparedStatement[] = [];
  for (const [printingId, card] of matches) {
    const url = String(card.card_url);
    const recordId = await stableId(`yuyutei:${url}:${observedAt}`);
    statements.push(db.prepare(`INSERT INTO tcg_source_records (id,source,source_key,payload,observed_at,created_at) VALUES (?,'yuyutei',?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,observed_at=excluded.observed_at`).bind(recordId, url, JSON.stringify(card), observedAt, observedAt));
    statements.push(db.prepare(`INSERT INTO tcg_price_observations (id,printing_id,source,source_kind,amount,currency,observed_at,source_record_id) VALUES (?,?,'yuyutei','market_price',?,'JPY',?,?)
      ON CONFLICT(printing_id,source,source_kind,observed_at) DO UPDATE SET amount=excluded.amount,currency=excluded.currency,source_record_id=excluded.source_record_id`)
      .bind(await stableId(`price:${printingId}:${observedAt}`), printingId, Number(card.price), observedAt, recordId));
  }
  await runStatements(db, statements);
  // Successful releases are saved first; the failure makes the runner retry this slice once.
  if (failed.length) throw new Error(`Saved ${matches.size} prices, failed ${failed.join('; ')}`);
  return matches.size;
}

// ---------- TCGplayer via tcgcsv (English Pokémon) ----------

type TcgcsvPrice = { productId?: number; subTypeName?: string; marketPrice?: number | null; midPrice?: number | null };

/** Base finish first. Reverse holo is a separate finish of the same card, so it is the last resort. */
export function tcgplayerFinishRank(subTypeName: string | undefined) {
  const name = String(subTypeName ?? '').toLowerCase();
  if (name === 'normal') return 0;
  if (name === 'holofoil') return 1;
  if (name.startsWith('unlimited')) return 2;
  if (name.startsWith('1st edition')) return 3;
  if (name.includes('reverse')) return 5;
  return 4;
}

export function pickTcgplayerPrices(prices: TcgcsvPrice[], printingsByProduct: Map<string, string[]>) {
  const best = new Map<string, { amount: number; rank: number; productId: number; subTypeName: string }>();
  for (const price of prices) {
    const amount = Number(price.marketPrice ?? price.midPrice);
    if (!price.productId || !Number.isFinite(amount) || amount <= 0) continue;
    const rank = tcgplayerFinishRank(price.subTypeName);
    for (const printingId of printingsByProduct.get(String(price.productId)) ?? []) {
      const current = best.get(printingId);
      if (!current || rank < current.rank) best.set(printingId, { amount, rank, productId: price.productId, subTypeName: String(price.subTypeName ?? '') });
    }
  }
  return best;
}

async function refreshTcgplayerIds(db: Db) {
  await db.prepare(`INSERT OR IGNORE INTO tcg_printing_external_ids (source,external_id,printing_id,variant_type)
    SELECT 'tcgplayer', CAST(j.value AS TEXT), p.id, json_extract(v.value,'$.type')
    FROM tcg_card_printings p, json_each(p.source_payload,'$.variants_detailed') v, json_each(v.value,'$.thirdParty') j
    WHERE p.language IN ('EN','JP') AND p.source_kind='tcgdex' AND j.key='tcgplayer' AND j.value IS NOT NULL`).run();
}

async function tcgplayerItems(db: Db, category: number) {
  await refreshTcgplayerIds(db);
  const body = await fetchJson(`${TCGCSV}/${category}/groups`) as { results?: Array<{ groupId?: number }> };
  return (body.results ?? []).map(group => String(group.groupId ?? '')).filter(id => /^\d+$/.test(id));
}

async function processTcgplayer(db: Db, category: number, groupIds: string[], observedAt: string) {
  let written = 0;
  for (const groupId of groupIds) {
    const body = await fetchJson(`${TCGCSV}/${category}/${groupId}/prices`) as { results?: TcgcsvPrice[] };
    const prices = body.results ?? [];
    const productIds = [...new Set(prices.map(price => String(price.productId ?? '')).filter(Boolean))];
    const printingsByProduct = new Map<string, string[]>();
    for (let start = 0; start < productIds.length; start += 90) {
      const chunk = productIds.slice(start, start + 90);
      const rows = (await db.prepare(`SELECT external_id,printing_id FROM tcg_printing_external_ids WHERE source='tcgplayer' AND external_id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ external_id: string; printing_id: string }>()).results;
      for (const row of rows) printingsByProduct.set(row.external_id, [...(printingsByProduct.get(row.external_id) ?? []), row.printing_id]);
    }
    const best = pickTcgplayerPrices(prices, printingsByProduct);
    const statements: D1PreparedStatement[] = [];
    for (const [printingId, price] of best) {
      const sourceKey = `tcgplayer:${price.productId}:${price.subTypeName}`;
      const recordId = await stableId(`${sourceKey}:${observedAt}`);
      const payload = JSON.stringify({ productId: price.productId, subTypeName: price.subTypeName, card_url: `https://www.tcgplayer.com/product/${price.productId}` });
      statements.push(db.prepare(`INSERT INTO tcg_source_records (id,source,source_key,payload,observed_at,created_at) VALUES (?,'tcgplayer',?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,observed_at=excluded.observed_at`).bind(recordId, sourceKey, payload, observedAt, observedAt));
      statements.push(db.prepare(`INSERT INTO tcg_price_observations (id,printing_id,source,source_kind,amount,currency,observed_at,source_record_id) VALUES (?,?,'tcgplayer','market_price',?,'USD',?,?)
        ON CONFLICT(printing_id,source,source_kind,observed_at) DO UPDATE SET amount=excluded.amount,source_record_id=excluded.source_record_id`)
        .bind(await stableId(`price:tcgplayer:${printingId}:${observedAt}`), printingId, price.amount, observedAt, recordId));
    }
    await runStatements(db, statements);
    written += best.size;
  }
  return written;
}

// ---------- Cycle runner ----------

type Job = { name: string; perTick: number; intervalDays: number; items: (db: Db, today: string) => Promise<string[]>; process: (db: Db, items: string[], observedAt: string) => Promise<number> };

async function runJob(db: Db, job: Job, now: Date): Promise<JobResult> {
  const today = now.toISOString().slice(0, 10);
  const cycleStart = new Date(Math.floor(now.getTime() / 86_400_000 / job.intervalDays) * job.intervalDays * 86_400_000).toISOString().slice(0, 10);
  let state = await db.prepare('SELECT job,cycle,observed_at,items,cursor,written,last_error FROM catalog_price_sync_state WHERE job=?').bind(job.name).first<State>();
  if (!state || state.cycle !== cycleStart) {
    const items = await job.items(db, today);
    state = { job: job.name, cycle: cycleStart, observed_at: now.toISOString(), items: JSON.stringify(items), cursor: 0, written: 0 };
    await db.prepare(`INSERT INTO catalog_price_sync_state (job,cycle,observed_at,items,cursor,written,last_error,updated_at) VALUES (?,?,?,?,0,0,NULL,?)
      ON CONFLICT(job) DO UPDATE SET cycle=excluded.cycle,observed_at=excluded.observed_at,items=excluded.items,cursor=0,written=0,last_error=NULL,updated_at=excluded.updated_at`)
      
      .bind(job.name, cycleStart, state.observed_at, state.items, now.toISOString()).run();
  }
  const items = JSON.parse(state.items) as string[];
  const slice = items.slice(state.cursor, state.cursor + job.perTick);
  if (!slice.length) return { job: job.name, cycle: state.cycle, processed: 0, cursor: state.cursor, total: items.length, written: state.written, done: true };
  try {
    const written = await job.process(db, slice, state.observed_at);
    const cursor = state.cursor + slice.length;
    await db.prepare('UPDATE catalog_price_sync_state SET cursor=?,written=written+?,last_error=NULL,updated_at=? WHERE job=?').bind(cursor, written, new Date().toISOString(), job.name).run();
    return { job: job.name, cycle: state.cycle, processed: slice.length, cursor, total: items.length, written: state.written + written, done: cursor >= items.length };
  } catch (error) {
    // Retry the same slice on the next tick. If it already failed last tick, skip it
    // so one broken upstream page cannot stall the rest of the cycle.
    const message = error instanceof Error ? error.message.slice(0, 500) : 'sync failed';
    const cursor = state.last_error ? state.cursor + slice.length : state.cursor;
    await db.prepare('UPDATE catalog_price_sync_state SET cursor=?,last_error=?,updated_at=? WHERE job=?').bind(cursor, state.last_error ? null : message, new Date().toISOString(), job.name).run();
    return { job: job.name, cycle: state.cycle, processed: 0, cursor, total: items.length, written: state.written, done: cursor >= items.length, error: message };
  }
}

export async function runCatalogPriceSync(db: Db, options: { parseApiKey?: string; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const jobs: Job[] = [
    { name: 'tcgplayer-pokemon-en', perTick: 12, intervalDays: 1, items: db => tcgplayerItems(db, POKEMON_CATEGORY.EN), process: (db, items, observedAt) => processTcgplayer(db, POKEMON_CATEGORY.EN, items, observedAt) },
    { name: 'tcgplayer-pokemon-jp', perTick: 15, intervalDays: 1, items: db => tcgplayerItems(db, POKEMON_CATEGORY.JP), process: (db, items, observedAt) => processTcgplayer(db, POKEMON_CATEGORY.JP, items, observedAt) },
  ];
  if (options.parseApiKey) {
    const apiKey = options.parseApiKey;
    jobs.push({ name: 'yuyutei-one-piece-jp', perTick: 3, intervalDays: 3, items: yuyuteiItems, process: (db, items, observedAt) => processYuyutei(db, items, observedAt, apiKey) });
  }
  const results: JobResult[] = [];
  for (const job of jobs) results.push(await runJob(db, job, now));
  return results;
}
