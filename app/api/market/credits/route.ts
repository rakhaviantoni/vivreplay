import {z} from 'zod';
import {db,errorResponse,guard,HttpError,user} from '@/lib/server/store';
import {ALLOWED_CREDIT_TOPUP_AMOUNTS,CREDIT_TOPUP_PACKAGES} from '@/lib/market/credits';
import {getCreditWallet,setAutoRenewPro} from '@/lib/server/credits';
import {normalizePromoCode,previewTopupPromo} from '@/lib/server/credit-promos';

const topupSchema=z.object({
  amount:z.number().int().min(10_000,'Minimum top-up is Rp 10,000.').max(10_000_000,'Maximum top-up is Rp 10,000,000.'),
  paymentMethod:z.string().trim().max(40).default('qris'),
  paymentChannel:z.string().trim().max(40).default('mpm'),
  promoCode:z.string().trim().max(32).optional(),
});

const patchSchema=z.object({
  autoRenewPro:z.boolean(),
});

export async function GET(){
  try{
    const profile=await user();
    const database=db();
    const [wallet,pendingRows]=await Promise.all([
      getCreditWallet(database,profile.id),
      database.prepare(`SELECT id,amount,currency,status,payment_id AS paymentId,details,created_at AS createdAt,expires_at AS expiresAt
        FROM checkout_orders
        WHERE buyer_id=? AND kind='CREDITS' AND status='PENDING_PAYMENT'
          AND (expires_at IS NULL OR expires_at > datetime('now'))
        ORDER BY created_at DESC LIMIT 10`).bind(profile.id).all<{id:string;amount:number;currency:string;status:string;paymentId:string|null;details:string|null;createdAt:string;expiresAt:string|null}>(),
    ]);
    const pendingOrders=(pendingRows.results??[]).map(row=>{
      let details:Record<string,unknown>={};
      try{details=JSON.parse(row.details??'{}') as Record<string,unknown>}catch{}
      return {
        id:row.id,
        amount:Number(row.amount),
        currency:row.currency||'IDR',
        status:row.status,
        paymentCreated:Boolean(row.paymentId&&!row.paymentId.startsWith('CREATING:')),
        paymentMethod:typeof details.ipaymuPaymentMethod==='string'?details.ipaymuPaymentMethod:typeof details.ipaymuSelectedMethod==='string'?details.ipaymuSelectedMethod:null,
        paymentChannel:typeof details.ipaymuPaymentChannel==='string'?details.ipaymuPaymentChannel:typeof details.ipaymuSelectedChannel==='string'?details.ipaymuSelectedChannel:null,
        paymentName:typeof details.ipaymuPaymentName==='string'?details.ipaymuPaymentName:typeof details.ipaymuSelectedName==='string'?details.ipaymuSelectedName:null,
        createdAt:row.createdAt,
        expiresAt:row.expiresAt,
      };
    });
    return Response.json({...wallet,pendingOrders,packages:CREDIT_TOPUP_PACKAGES},{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    return errorResponse(error);
  }
}

export async function PATCH(request:Request){
  try{
    guard(request);
    const profile=await user();
    const input=patchSchema.parse(await request.json());
    const autoRenewPro=await setAutoRenewPro(db(),profile.id,input.autoRenewPro);
    return Response.json({autoRenewPro});
  }catch(error){
    return errorResponse(error);
  }
}

export async function POST(request:Request){
  try{
    guard(request);
    const profile=await user();
    const input=topupSchema.parse(await request.json());
    const database=db();
    const normalizedPromo=normalizePromoCode(input.promoCode);
    if(normalizedPromo){
      const check=await previewTopupPromo(database,{profileId:profile.id,amount:input.amount,code:normalizedPromo});
      if(!check.eligible)throw new HttpError(400,check.reason??'Promo code cannot be applied to this top-up.');
    }
    const orderId=crypto.randomUUID();
    const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString().replace('T',' ').slice(0,19);
    const details=JSON.stringify({
      creditAmount:input.amount,
      ...(normalizedPromo?{promoCode:normalizedPromo}:{}),
      customerName:profile.display_name||profile.username||'Collector',
      customerPhone:profile.phone||'',
      ipaymuSelectedMethod:input.paymentMethod,
      ipaymuSelectedChannel:input.paymentChannel,
    });
    await database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,items,details,subtotal,shipping_fee,amount,currency,status,expires_at)
      VALUES (?,'CREDITS',?,'[]',?,?,0,?,'IDR','PENDING_PAYMENT',?)`).bind(
      orderId,
      profile.id,
      details,
      input.amount,
      input.amount,
      expiresAt,
    ).run();
    return Response.json({
      id:orderId,
      checkoutUrl:`/checkout/order/${orderId}`,
      amount:input.amount,
    },{status:201});
  }catch(error){
    if(error instanceof HttpError)return errorResponse(error);
    return errorResponse(error);
  }
}
