import { database } from '@/lib/server/database';
import { PRICECHARTING_USD_TO_IDR_RATE } from '@/lib/market/pricecharting';

const printingIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function parseJson(value: unknown) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}

async function fromD1(printingId: string) {
  const { results } = await database().prepare(`
    SELECT amount,currency,observed_at,source,source_kind,source_payload FROM (
      SELECT p.amount,p.currency,p.observed_at,p.source,p.source_kind,s.payload AS source_payload
      FROM tcg_price_observations p
      LEFT JOIN tcg_source_records s ON s.id=p.source_record_id
      WHERE p.printing_id=? AND p.source IN ('yuyutei','tcgplayer') AND p.source_kind='market_price'
      ORDER BY p.observed_at DESC LIMIT 60
    ) ORDER BY observed_at ASC
  `).bind(printingId).all<Record<string, unknown>>();
  return results.map(row => ({
    amount: row.amount, currency: row.currency, observed_at: row.observed_at,
    source: row.source, source_kind: row.source_kind,
    source_record: row.source_payload == null ? null : { payload: parseJson(row.source_payload) },
  }));
}

export async function GET(request: Request) {
  const configuredRate=Number(process.env.JPY_TO_IDR_RATE??'');
  const jpyToIdrRate=Number.isFinite(configuredRate)&&configuredRate>0?configuredRate:110;
  const configuredUsdRate=Number(process.env.USD_TO_IDR_RATE??'');
  const usdToIdrRate=Number.isFinite(configuredUsdRate)&&configuredUsdRate>0?configuredUsdRate:PRICECHARTING_USD_TO_IDR_RATE;
  const printingId = new URL(request.url).searchParams.get('printingId')?.trim() ?? '';
  if (!printingIdPattern.test(printingId)) return Response.json({ history: [] }, { status: 400 });
  let history:unknown[];
  try { history = await fromD1(printingId); }
  catch { return Response.json({ history: [],jpyToIdrRate,usdToIdrRate }, { status: 503 }); }
  return Response.json({ history,jpyToIdrRate,usdToIdrRate }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } });
}
