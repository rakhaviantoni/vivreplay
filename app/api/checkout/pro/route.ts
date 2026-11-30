import {db,errorResponse,guard,user,optionalUser,HttpError} from '@/lib/server/store';
import {getCurrentUser} from '@/lib/server/auth';
import {getEnabledXenithPaymentChannels,getXenithPaymentChannelChoices,getXenithPaymentChannels,hasMarketXenithPaymentConfig,xenithExpiryTimestamp,parseCheckoutTimestamp} from '@/lib/server/xenith';
import {fetchMarketPolicies,MARKET_BUYER_FEE_CAP,MARKET_FREE_SOCIAL_POSTS_PER_WEEK,MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH,MARKET_PRO_SHIPPING_VOUCHERS_PER_YEAR,MARKET_PRO_SHIPPING_VOUCHER_SHARE,MARKET_PRO_SHIPPING_VOUCHER_CAP} from '@/lib/market/policy';
import {getProPricing} from '@/lib/market/pro-pricing';
import {getCreditWallet,spendCredits} from '@/lib/server/credits';
import {sendMarketEmail} from '@/lib/server/market-notifications';

const PAID_INTRO_STATUSES="'PROCESSING','PAID','COMPLETED'";

async function updatePendingPaymentChoice(database:ReturnType<typeof db>,orderId:string,method:string,channel:string){
  const order=await database.prepare("SELECT payment_id AS paymentId,details FROM checkout_orders WHERE id=? AND kind='PRO' AND status='PENDING_PAYMENT'").bind(orderId).first<{paymentId:string|null;details:string}>();
  if(!order||order.paymentId)return;
  let details:Record<string,unknown>={};
  try{const parsed=JSON.parse(order.details) as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))details=parsed as Record<string,unknown>}catch{}
  details.ipaymuSelectedMethod=method;
  details.ipaymuSelectedChannel=channel;
  await database.prepare("UPDATE checkout_orders SET details=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND kind='PRO' AND status='PENDING_PAYMENT' AND payment_id IS NULL").bind(JSON.stringify(details),orderId).run();
}

async function introStatus(profileId?:string|null,checkCapacity=true,knownPricing?:Awaited<ReturnType<typeof getProPricing>>){
  const database=db();
  const pricing=knownPricing??await getProPricing(database);
  const claimed=checkCapacity?(await database.prepare(`SELECT COUNT(DISTINCT buyer_id) AS total FROM checkout_orders
    WHERE kind='PRO' AND json_extract(details,'$.introOffer')=1 AND (
      status IN ('PAYMENT_REVIEW','PROCESSING','PAID','COMPLETED') OR
      (status='PENDING_PAYMENT' AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP))
    )`).first<{total:number}>())?.total??0:0;
  let priorPaid=false;
  let pendingOrderId:string|null=null;
  if(profileId){
    priorPaid=Boolean(await database.prepare(`SELECT 1 FROM checkout_orders WHERE kind='PRO' AND buyer_id=?
      AND json_extract(details,'$.introOffer')=1 AND status IN (${PAID_INTRO_STATUSES}) LIMIT 1`).bind(profileId).first());
    pendingOrderId=(await database.prepare(`SELECT id FROM checkout_orders WHERE kind='PRO' AND buyer_id=?
      AND json_extract(details,'$.introOffer')=1 AND status='PENDING_PAYMENT'
      AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) ORDER BY created_at DESC LIMIT 1`).bind(profileId).first<{id:string}>())?.id??null;
  }
  const promoOpen=Boolean(pricing.introAmount&&pricing.introEndsAt&&Date.now()<Date.parse(pricing.introEndsAt));
  const spotsRemaining=checkCapacity&&pricing.introLimit>0?Math.max(0,pricing.introLimit-claimed):null;
  const hasCapacity=!checkCapacity||pricing.introLimit===0||(spotsRemaining??0)>0||Boolean(pendingOrderId);
  return {promoOpen,spotsRemaining,eligible:promoOpen&&!priorPaid&&hasCapacity,pendingOrderId,priorPaid};
}

export async function GET(){
  try{
    const database=db();
    const [pricing,policies,profile]=await Promise.all([
      getProPricing(database),fetchMarketPolicies(database),optionalUser().catch(()=>null),
    ]);
    const policy=policies.pro;
    const freePolicy=policies.free;
    const intro=await introStatus(profile?.id,true,pricing).catch(()=>({promoOpen:false,spotsRemaining:null,eligible:false,pendingOrderId:null,priorPaid:false}));
    const canBuyIntro=intro.eligible&&profile?.tier!=='pro';
    const available=hasMarketXenithPaymentConfig()&&Boolean(pricing.amount&&pricing.durationDays);
    let paymentChannels=[] as Awaited<ReturnType<typeof getXenithPaymentChannelChoices>>;
    let paymentChannelStatus:'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready'='not_configured';
    if(hasMarketXenithPaymentConfig()){
      let reportedChannels:Awaited<ReturnType<typeof getXenithPaymentChannels>>=[];
      try{reportedChannels=await getXenithPaymentChannels()}catch{paymentChannelStatus='provider_unavailable'}
      if(reportedChannels.length){try{paymentChannels=await getXenithPaymentChannelChoices(database);paymentChannelStatus=paymentChannels.some(channel=>channel.available!==false)?'ready':'all_disabled'}catch{paymentChannelStatus='settings_unavailable'}}
      else if(paymentChannelStatus!=='provider_unavailable')paymentChannelStatus='no_active_channels';
    }
    return Response.json({
      available,
      paymentChannels,
      paymentChannelStatus,
      amount:canBuyIntro?pricing.introAmount:pricing.amount,
      standardAmount:pricing.amount,
      durationDays:pricing.durationDays,
      annualAmount:pricing.annualAmount,
      annualDurationDays:pricing.annualDurationDays,
      introOffer:canBuyIntro,
      introOfferEndsAt:intro.promoOpen?pricing.introEndsAt:null,
      introOfferLimit:intro.promoOpen?pricing.introLimit:null,
      introOfferSpotsRemaining:intro.promoOpen?intro.spotsRemaining:null,
      maxActiveListings:policy.maxActiveListings,
      freeMaxActiveListings:freePolicy.maxActiveListings,
      annualMaxActiveListings:policies.proAnnual.maxActiveListings,
      freeDurationDays:freePolicy.durationDays,
      annualDurationDaysForListings:policies.proAnnual.durationDays,
      freeListingLimits:{maxListingCopies:freePolicy.maxListingCopies,maxCopiesPerCard:freePolicy.maxCopiesPerCard,maxCardTypes:freePolicy.maxCardTypes},
      monthlyListingLimits:{maxListingCopies:policy.maxListingCopies,maxCopiesPerCard:policy.maxCopiesPerCard,maxCardTypes:policy.maxCardTypes},
      annualListingLimits:{maxListingCopies:policies.proAnnual.maxListingCopies,maxCopiesPerCard:policies.proAnnual.maxCopiesPerCard,maxCardTypes:policies.proAnnual.maxCardTypes},
      freeProductStock:freePolicy.maxProductStock,
      monthlyProductStock:policy.maxProductStock,
      annualProductStock:policies.proAnnual.maxProductStock,
      commissionPercent:policy.commissionPercent,
      freeCommissionPercent:freePolicy.commissionPercent,
      sellerFeeMinimum:policies.sellerFeeMinimum,
      buyerFeePercent:policy.commissionPercent,
      freeBuyerFeePercent:freePolicy.commissionPercent,
      buyerFeeCap:MARKET_BUYER_FEE_CAP,
      buyerFeeMinimum:policies.buyerFeeMinimum,
      shippingVouchersPerMonth:MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH,
      shippingVouchersPerYear:MARKET_PRO_SHIPPING_VOUCHERS_PER_YEAR,
      shippingVoucherMinSubtotal:policies.shippingVoucherMinSubtotal,
      shippingVoucherSharePercent:MARKET_PRO_SHIPPING_VOUCHER_SHARE*100,
      shippingVoucherCap:MARKET_PRO_SHIPPING_VOUCHER_CAP,
      canAutoRenew:policy.canAutoRenew,
      freeCanAutoRenew:freePolicy.canAutoRenew,
      freeSocialPostsPerWeek:MARKET_FREE_SOCIAL_POSTS_PER_WEEK,
      currency:'IDR',
    },{headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie'}});
  }catch(error){return errorResponse(error)}
}

export async function POST(request:Request){
  try{
    guard(request);
    const body=await request.json().catch(()=>({})) as {introOffer?:boolean;payWithCredits?:boolean;applyCredits?:boolean;paymentMethod?:string;paymentChannel?:string;billingPeriod?:'monthly'|'yearly'};
    const profile=await user();
    const account=await getCurrentUser();
    if(!account?.email)throw new HttpError(401,'Sign in with an email address to continue.');
    const pricing=await getProPricing(db());
    const billingPeriod=body.billingPeriod==='yearly'?'yearly':'monthly';
    const amount=billingPeriod==='yearly'?pricing.annualAmount:pricing.amount;
    const durationDays=billingPeriod==='yearly'?pricing.annualDurationDays:pricing.durationDays;
    if(body.payWithCredits){
      if(!amount||!durationDays)throw new HttpError(503,'Market Pro checkout is temporarily unavailable.');
      if(profile.tier==='pro'&&billingPeriod!=='yearly')throw new HttpError(409,'Your Pro membership is already active. Choose the annual plan to extend it.');
      const database=db();
      const orderId=crypto.randomUUID();
      const spend=await spendCredits(database,{
        profileId:profile.id,
        amount,
        kind:'PRO',
        referenceId:orderId,
        description:`Market Pro (${billingPeriod})`,
      });
      if(!spend.ok)throw new HttpError(402,'Insufficient VivrePlay Credits balance.');
      await database.batch([
        database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,items,details,subtotal,shipping_fee,amount,currency,status,payment_id,paid_at,fulfilled_at)
          VALUES (?,'PRO',?,'[]',?,?,0,?,'IDR','PAID',?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).bind(orderId,profile.id,JSON.stringify({durationDays,billingPeriod,paidWithCredits:true}),amount,amount,`CREDITS:${orderId}`),
        database.prepare(`UPDATE profiles SET tier='pro',pro_billing_period=?,pro_expires_at=datetime(max(COALESCE(pro_expires_at,CURRENT_TIMESTAMP),CURRENT_TIMESTAMP), '+' || ? || ' days') WHERE id=?`).bind(billingPeriod,durationDays,profile.id),
      ]);
      await sendMarketEmail(profile.id,'pro-activated','Market Pro',orderId,{membershipDays:durationDays,amount,currency:'IDR'}).catch(()=>{});
      return Response.json({id:orderId,paidWithCredits:true,balance:spend.balance,amount,billingPeriod},{status:200});
    }
    if(!hasMarketXenithPaymentConfig()||!amount||!durationDays)throw new HttpError(503,'Market Pro checkout is temporarily unavailable.');
    const paymentMethod=body.paymentMethod??'qris';
    const paymentChannel=body.paymentChannel??'QRIS';
    if(!['va','cstore','qris','cc','paylater','ewallet'].includes(paymentMethod)||!(/^[A-Za-z0-9._-]{2,32}$/.test(paymentChannel)))throw new HttpError(400,'Choose a valid payment method.');
    const channels=await getEnabledXenithPaymentChannels(db(),{forceRefresh:true}).catch(()=>[]);
    if(!channels.some(channel=>channel.method===paymentMethod&&channel.channel.toLowerCase()===paymentChannel.toLowerCase()))throw new HttpError(409,'That payment option is temporarily unavailable. Choose another method.');
    if(profile.tier==='pro'&&billingPeriod!=='yearly')throw new HttpError(409,'Your Pro membership is already active. Choose the annual plan to extend it.');
    const name=String(profile.display_name||account.name||account.email.split('@')[0]||'VivrePlay member').trim();
    const phone=String(profile.phone??'').replace(/[\s().-]/g,'');

    const database=db();
    const unresolvedOrder=await database.prepare(`SELECT id FROM checkout_orders
      WHERE kind='PRO' AND buyer_id=? AND status IN ('EXPIRED','PAYMENT_REVIEW') AND payment_id LIKE 'CREATING:%'
      ORDER BY updated_at DESC LIMIT 1`).bind(profile.id).first<{id:string}>();
    if(unresolvedOrder)throw new HttpError(409,'We’re still confirming a previous payment. Contact support before trying again.');
    const pendingOrders=(await database.prepare(`SELECT id,payment_id AS paymentId,details,expires_at AS expiresAt,updated_at AS updatedAt
      FROM checkout_orders WHERE kind='PRO' AND buyer_id=? AND status='PENDING_PAYMENT'
      ORDER BY created_at DESC LIMIT 20`).bind(profile.id).all<{id:string;paymentId:string|null;details:string;expiresAt:string|null;updatedAt:string|null}>()).results;
    let resumableOrder:{id:string;paymentId:string|null;details:string}|null=null;
    for(const pendingOrder of pendingOrders){
      let pendingDetails:Record<string,unknown>={};
      try{const parsed=JSON.parse(pendingOrder.details) as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))pendingDetails=parsed as Record<string,unknown>}catch{}
      const pendingPaymentExpiry=pendingDetails.ipaymuPaymentMethod
        ?xenithExpiryTimestamp(pendingDetails.ipaymuPaymentExpiresAt,pendingDetails.ipaymuPaymentCreatedAt,pendingOrder.updatedAt)
        :null;
      const pendingStoredExpiry=parseCheckoutTimestamp(pendingOrder.expiresAt,'Z');
      const pendingExpiry=pendingPaymentExpiry??(pendingStoredExpiry!==null&&Number.isFinite(pendingStoredExpiry)?pendingStoredExpiry:null);
      if(pendingExpiry===null||pendingExpiry>Date.now()||pendingOrder.paymentId?.startsWith('CREATING:')){
        resumableOrder={id:pendingOrder.id,paymentId:pendingOrder.paymentId,details:pendingOrder.details};
        break;
      }
      if(pendingPaymentExpiry!==null)pendingDetails.ipaymuExpiredByProviderAt??=new Date().toISOString();
      const expirySql=pendingExpiry!==null?new Date(pendingExpiry).toISOString().slice(0,19).replace('T',' '):null;
      await database.prepare(`UPDATE checkout_orders SET status='EXPIRED',details=?,expires_at=COALESCE(?,expires_at),updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND buyer_id=? AND kind='PRO' AND status='PENDING_PAYMENT'`).bind(JSON.stringify(pendingDetails),expirySql,pendingOrder.id,profile.id).run();
    }
    if(resumableOrder){
      await updatePendingPaymentChoice(database,resumableOrder.id,paymentMethod,paymentChannel);
      let pendingDetails:Record<string,unknown>={};
      try{const parsed=JSON.parse(resumableOrder.details) as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))pendingDetails=parsed as Record<string,unknown>}catch{}
      return Response.json({id:resumableOrder.id,checkoutUrl:`/checkout/order/${encodeURIComponent(resumableOrder.id)}`,introOffer:Boolean(pendingDetails.introOffer),billingPeriod:pendingDetails.billingPeriod==='yearly'?'yearly':'monthly',paymentCreated:Boolean(resumableOrder.paymentId&&!resumableOrder.paymentId.startsWith('CREATING:'))},{status:200});
    }
    if(!/^\+?[0-9]{5,15}$/.test(phone))throw new HttpError(400,'Add a valid phone number with 5 to 15 digits to your profile before continuing.');
    const intro=await introStatus(profile.id,true,pricing);
    if(billingPeriod==='monthly'&&intro.pendingOrderId){await updatePendingPaymentChoice(db(),intro.pendingOrderId,paymentMethod,paymentChannel);return Response.json({id:intro.pendingOrderId,checkoutUrl:`/checkout/order/${encodeURIComponent(intro.pendingOrderId)}`,introOffer:true,billingPeriod},{status:200});}
    if(billingPeriod==='monthly'&&body.introOffer===true&&!intro.eligible)throw new HttpError(409,'The launch offer is no longer available. Refresh the page to see the current price.');

    const orderId=crypto.randomUUID();
    const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString().replace('T',' ').slice(0,19);
    const introPrice=pricing.introAmount;
    let introOffer=false;
    if(billingPeriod==='monthly'&&body.introOffer!==false&&intro.eligible&&introPrice&&pricing.introEndsAt){
      const details=JSON.stringify({durationDays,billingPeriod,customerName:name,customerPhone:phone,introOffer:true,ipaymuSelectedMethod:paymentMethod,ipaymuSelectedChannel:paymentChannel});
      const result=await database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,items,details,subtotal,shipping_fee,amount,currency,status,expires_at)
        SELECT ?,'PRO',?,'[]',?,?,0,?,'IDR','PENDING_PAYMENT',?
        WHERE julianday(?)>julianday('now')
          AND (?=0 OR (SELECT COUNT(DISTINCT buyer_id) FROM checkout_orders WHERE kind='PRO' AND json_extract(details,'$.introOffer')=1 AND (
            status IN ('PAYMENT_REVIEW','PROCESSING','PAID','COMPLETED') OR
            (status='PENDING_PAYMENT' AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP))
          )) < ?)
          AND NOT EXISTS(SELECT 1 FROM checkout_orders WHERE kind='PRO' AND buyer_id=? AND json_extract(details,'$.introOffer')=1 AND (
            status IN ('PAYMENT_REVIEW','PROCESSING','PAID','COMPLETED') OR
            (status='PENDING_PAYMENT' AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP))
          ))`).bind(orderId,profile.id,details,introPrice,introPrice,expiresAt,pricing.introEndsAt,pricing.introLimit,pricing.introLimit,profile.id).run();
      introOffer=Number(result.meta?.changes??0)>0;
      if(!introOffer){
        const retry=(await database.prepare(`SELECT id FROM checkout_orders WHERE kind='PRO' AND buyer_id=? AND json_extract(details,'$.introOffer')=1
          AND status='PENDING_PAYMENT' AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) ORDER BY created_at DESC LIMIT 1`).bind(profile.id).first<{id:string}>())?.id;
        if(retry){await updatePendingPaymentChoice(database,retry,paymentMethod,paymentChannel);return Response.json({id:retry,checkoutUrl:`/checkout/order/${encodeURIComponent(retry)}`,introOffer:true},{status:200});}
        if(body.introOffer===true)throw new HttpError(409,'The launch offer just ran out. Refresh the page to see the current price.');
      }
    }
    const finalAmount=introOffer?introPrice!:amount;
    if(!introOffer){
      const details=JSON.stringify({durationDays,billingPeriod,customerName:name,customerPhone:phone,introOffer:false,ipaymuSelectedMethod:paymentMethod,ipaymuSelectedChannel:paymentChannel});
      await database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,items,details,subtotal,shipping_fee,amount,currency,status,expires_at) VALUES (?,'PRO',?,'[]',?,?,0,?,'IDR','PENDING_PAYMENT',?)`).bind(orderId,profile.id,details,finalAmount,finalAmount,expiresAt).run();
    }
    let payableAmount=finalAmount;
    let creditsApplied=0;
    if(body.applyCredits){
      const wallet=await getCreditWallet(database,profile.id);
      if(wallet.balance>0){
        const toApply=Math.min(wallet.balance,finalAmount);
        const spend=await spendCredits(database,{
          profileId:profile.id,
          amount:toApply,
          kind:'PRO',
          referenceId:orderId,
          description:toApply>=finalAmount?`Market Pro (${billingPeriod})`:`Partial credits for Market Pro (${billingPeriod})`,
        });
        if(spend.ok){
          creditsApplied=toApply;
          payableAmount=Math.max(0,finalAmount-toApply);
          if(payableAmount===0){
            await database.batch([
              database.prepare(`UPDATE checkout_orders SET status='PAID',amount=0,payment_id=?,details=json_set(details,'$.paidWithCredits',1,'$.creditsApplied',?),paid_at=CURRENT_TIMESTAMP,fulfilled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(`CREDITS:${orderId}`,creditsApplied,orderId),
              database.prepare(`UPDATE profiles SET tier='pro',pro_billing_period=?,pro_expires_at=datetime(max(COALESCE(pro_expires_at,CURRENT_TIMESTAMP),CURRENT_TIMESTAMP), '+' || ? || ' days') WHERE id=?`).bind(billingPeriod,durationDays,profile.id),
            ]);
            await sendMarketEmail(profile.id,'pro-activated','Market Pro',orderId,{membershipDays:durationDays,amount:finalAmount,currency:'IDR'}).catch(()=>{});
            return Response.json({id:orderId,paidWithCredits:true,creditsApplied,balance:spend.balance,amount:0,billingPeriod},{status:200});
          }
          await database.prepare(`UPDATE checkout_orders SET amount=?,details=json_set(details,'$.creditsApplied',?,'$.originalAmount',?),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT'`).bind(payableAmount,creditsApplied,finalAmount,orderId).run();
        }
      }
    }
    return Response.json({id:orderId,checkoutUrl:`/checkout/order/${orderId}`,introOffer,amount:payableAmount,creditsApplied,billingPeriod},{status:201});
  }catch(error){return errorResponse(error)}
}
