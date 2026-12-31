import {env} from 'cloudflare:workers';
import {database} from '@/lib/server/database';
import {runCatalogPriceSync} from '@/lib/server/catalog-price-sync';
export async function POST(request:Request){
  const secrets=env as unknown as {PRO_MEMBERSHIP_CRON_SECRET?:string;PARSE_API_KEY?:string};
  if(!secrets.PRO_MEMBERSHIP_CRON_SECRET||request.headers.get('authorization')!==`Bearer ${secrets.PRO_MEMBERSHIP_CRON_SECRET}`){
    return Response.json({error:'Unauthorized.'},{status:401,headers:{'Cache-Control':'no-store'}});
  }
  const results=await runCatalogPriceSync(database(),{parseApiKey:secrets.PARSE_API_KEY});
  // Upstream failures are stored in catalog_price_sync_state and retried next tick,
  // so they do not fail the whole scheduled run.
  return Response.json({ok:true,results},{headers:{'Cache-Control':'no-store'}});
}
