import {z} from 'zod';
import {db,errorResponse} from '@/lib/server/store';
import {isCurrentUserAdmin} from '@/lib/server/admin-auth';
import {getXenithPaymentChannels,getXenithPaymentChannelSettings,hasXenithPaymentConfig,parseXenithPaymentChannelSettings} from '@/lib/server/xenith';

const settingsSchema=z.object({disabledChannels:z.array(z.string().regex(/^(va|cstore|qris|cc|paylater|ewallet):[a-z0-9._-]{2,32}$/)).max(300)});

export async function GET(){
  try{
    if(!await isCurrentUserAdmin())return Response.json({error:'Admin access is required.'},{status:403});
    const database=db();
    const [settings]=await Promise.all([getXenithPaymentChannelSettings(database)]);
    let channels:Awaited<ReturnType<typeof getXenithPaymentChannels>>=[];
    const configured=hasXenithPaymentConfig();
    let providerAvailable=false;
    if(configured){
      try{channels=await getXenithPaymentChannels();providerAvailable=true}catch{}
    }
    return Response.json({channels,disabledChannels:settings.disabledChannels,configured,providerAvailable},{headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie'}});
  }catch(error){return errorResponse(error)}
}

export async function POST(request:Request){
  try{
    if(!await isCurrentUserAdmin())return Response.json({error:'Admin access is required.'},{status:403});
    const body=settingsSchema.parse(await request.json());
    const settings=parseXenithPaymentChannelSettings(body);
    const database=db();
    await database.prepare(`INSERT INTO app_settings (key,value,updated_at) VALUES ('xenith_payment_channels',?,CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`).bind(JSON.stringify(settings)).run();
    return Response.json({success:true,disabledChannels:settings.disabledChannels},{headers:{'Cache-Control':'private, no-store, max-age=0'}});
  }catch(error){return errorResponse(error)}
}
