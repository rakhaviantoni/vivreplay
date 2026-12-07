import {db,errorResponse,user,HttpError} from '@/lib/server/store';
import {getCurrentUser} from '@/lib/server/auth';
import {clearXenithPaymentAttempt,createXenithPayin,findXenithPayinsByReference,getEnabledXenithPaymentChannels,getXenithPaymentChannelChoices,getXenithAttemptState,getXenithMode,getXenithPayinDetail,getXenithPaymentChannels,hasXenithPaymentConfig,hasMarketXenithPaymentConfig,normalizeXenithChannel,XenithPaymentStartError,xenithCheckoutExpiresAt,xenithExpiryTimestamp,xenithPayableTotal,parseCheckoutTimestamp,type XenithPayinRecord} from '@/lib/server/xenith';
import {sendMarketEmail,sendMarketEmailOnce} from '@/lib/server/market-notifications';
import {sealedProductById,sealedProductKinds} from '@/lib/market/sealed-products';

type Order={id:string;kind:string;buyerId:string;sellerId:string|null;listingId:string|null;items:string;details:string;subtotal:number;amount:number;shippingFee:number;title:string|null;paymentId:string|null;status:string;expiresAt:string|null;updatedAt:string|null;createdAt:string|null};
type OrderItem={printingId:string;quantity:number;unitAmount:number;sealedProductId?:string;generalProduct?:{category:string;brand?:string;model?:string}};
type PaymentChoice={paymentMethod?:string;paymentChannel?:string};

export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const profile=await user();
    const {id}=await params;
    const database=db();
    const order=await database.prepare("SELECT id,kind,buyer_id AS buyerId,seller_id AS sellerId,payment_id AS paymentId,status,details,amount,created_at AS createdAt,updated_at AS updatedAt FROM checkout_orders WHERE id=?").bind(id).first<{id:string;kind:string;buyerId:string;sellerId:string|null;paymentId:string|null;status:string;details:string;amount:number;createdAt:string|null;updatedAt:string|null}>();
    if(!order||order.buyerId!==profile.id)throw new HttpError(404,'Checkout was not found.');
    if(order.status!=='PENDING_PAYMENT')throw new HttpError(409,'This checkout is no longer payable.');
    let details:Record<string,unknown>={};
    try{const parsed=JSON.parse(order.details) as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))details=parsed as Record<string,unknown>}catch{}
    let paymentId=order.paymentId;
    let paymentRecovery:'none'|'recovered'|'cleared'|'multiple'|'unavailable'='none';
    const claimCreatedAt=parseCheckoutTimestamp(order.updatedAt,'Z')??NaN;
    const legacyAttempt=!paymentId&&typeof details.ipaymuPaymentStartAttemptAt==='string'&&!details.ipaymuPaymentRecoveryCheckedAt;
    const staleAttempt=Number.isFinite(claimCreatedAt)&&Date.now()-claimCreatedAt>45_000;
    let shouldRecover=(paymentId?.startsWith('CREATING:')&&!details.ipaymuPaymentMethod&&staleAttempt)||(legacyAttempt&&staleAttempt);
    if(legacyAttempt&&staleAttempt){
      const recoveryClaim=`CREATING:${crypto.randomUUID()}`;
      const claimed=await database.prepare("UPDATE checkout_orders SET payment_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS NULL").bind(recoveryClaim,order.id).run();
      if(claimed.meta.changes)paymentId=recoveryClaim;
      else{
        const latest=await database.prepare("SELECT payment_id AS paymentId FROM checkout_orders WHERE id=?").bind(order.id).first<{paymentId:string|null}>();
        paymentId=latest?.paymentId??null;
        shouldRecover=false;
      }
    }
    if(shouldRecover){
      try{
        const history=await findXenithPayinsByReference(order.id);
        const active=history.filter(tx=>String(tx.status??'').toUpperCase()==='PENDING'||String(tx.status??'').toUpperCase()==='SUCCESS').sort((a,b)=>Date.parse(String(b.createdTime??''))-Date.parse(String(a.createdTime??'')));
        const currentExpired=history.find(tx=>String(tx.status??'').toUpperCase()==='EXPIRED');
        if(currentExpired){
          const expiryTimestamp=xenithExpiryTimestamp(details.ipaymuPaymentExpiresAt,details.ipaymuPaymentCreatedAt,order.updatedAt)??Date.now();
          details.ipaymuExpiredByProviderAt=new Date().toISOString();
          details.ipaymuPaymentAwaitingConfirmation=false;
          const expirySql=new Date(expiryTimestamp).toISOString().slice(0,19).replace('T',' ');
          const expired=await database.prepare("UPDATE checkout_orders SET status='EXPIRED',details=?,expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS ?").bind(JSON.stringify(details),expirySql,order.id,paymentId).run();
          if(expired.meta.changes){order.status='EXPIRED';paymentRecovery='cleared';if(order.kind==='MARKET'){const title='Market order';await Promise.all([sendMarketEmail(order.buyerId,'order-expired',title,order.id),...(order.sellerId?[sendMarketEmail(order.sellerId,'order-expired',title,order.id)]:[])])}else if(order.kind==='PRO'){await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`)}}
        }else if(active.length){
          const latest:XenithPayinRecord=active[0];
          const gateway=await getXenithPayinDetail(latest.id).catch(()=>latest);
          const rawMethod=String(gateway.paymentMethod??'').toUpperCase();
          const method=rawMethod==='QR_CODE'?'qris':rawMethod==='VIRTUAL_ACCOUNT'?'va':rawMethod==='EWALLET'?'ewallet':rawMethod==='CREDIT_CARD'?'cc':String(details.ipaymuSelectedMethod??'qris').toLowerCase();
          const channel=String(gateway.paymentChannel??details.ipaymuSelectedChannel??'QRIS');
          const codeType=String(gateway.paymentCodeType??'').toUpperCase();
          const paymentCode=typeof gateway.paymentCode==='string'?gateway.paymentCode:'';
          details.ipaymuPaymentMethod=method;
          details.ipaymuPaymentChannel=channel;
          details.ipaymuPaymentName=String(details.ipaymuSelectedName??channel);
          details.ipaymuPaymentNo=codeType==='ACCOUNT_NUMBER'?paymentCode:details.ipaymuPaymentNo??null;
          details.ipaymuPaymentQrString=codeType==='QR_TEXT'||method==='qris'?paymentCode||null:details.ipaymuPaymentQrString??null;
          details.ipaymuCheckoutUrl=codeType==='PAYMENT_LINK'?paymentCode:details.ipaymuCheckoutUrl??null;
          details.ipaymuTransactionId=gateway.id;
          details.ipaymuSessionId=gateway.id;
          details.ipaymuPaymentFee=Number.isFinite(Number(gateway.feeAmount))?Math.round(Number(gateway.feeAmount)):null;
          details.ipaymuPaymentTotal=xenithPayableTotal(order.amount,method,details.ipaymuPaymentFee,gateway.paymentAmount);
          details.ipaymuPaymentCreatedAt=gateway.createdTime??null;
          details.ipaymuPaymentExpiresAt=gateway.expirationTime??null;
          details.ipaymuMode=getXenithMode();
          delete details.ipaymuPaymentStartAttemptAt;
          details.ipaymuActiveTransactionIds=active.map(tx=>tx.id);
          delete details.ipaymuRecoveryTransactionIds;
          if(active.length>1)details.ipaymuAttemptCount=active.length;
          const saved=await database.prepare("UPDATE checkout_orders SET payment_id=?,details=?,expires_at=COALESCE(?,expires_at),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id=?").bind(gateway.id,JSON.stringify(details),details.ipaymuPaymentExpiresAt??null,order.id,paymentId).run();
          if(saved.meta.changes){paymentId=gateway.id;paymentRecovery=active.length>1?'multiple':'recovered'}
        }else{
          details=clearXenithPaymentAttempt(details);
          const checkoutExpiry=xenithCheckoutExpiresAt(details.ipaymuCheckoutExpiresAt,order.createdAt);
          const cleared=await database.prepare("UPDATE checkout_orders SET payment_id=NULL,details=?,expires_at=COALESCE(?,expires_at),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id=?").bind(JSON.stringify(details),checkoutExpiry,order.id,paymentId).run();
          if(cleared.meta.changes){paymentId=null;paymentRecovery='cleared'}
        }
      }catch(error){paymentRecovery='unavailable';console.error('xenith_payment_recovery_failed',{orderId:order.id,error:error instanceof Error?error.message:'unknown'})}
    }
    if(order.status==='PENDING_PAYMENT'&&!paymentId){
      const checkoutExpiry=xenithCheckoutExpiresAt(details.ipaymuCheckoutExpiresAt,order.createdAt);
      const checkoutExpiryTime=parseCheckoutTimestamp(checkoutExpiry,'Z');
      if(checkoutExpiryTime!==null&&checkoutExpiryTime<=Date.now()){
        const expirySql=new Date(checkoutExpiryTime).toISOString().slice(0,19).replace('T',' ');
        const expired=await database.prepare("UPDATE checkout_orders SET status='EXPIRED',expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS NULL").bind(expirySql,order.id).run();
        if(expired.meta.changes){order.status='EXPIRED';paymentRecovery='cleared';if(order.kind==='PRO')await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`)}
      }
    }
    const configured=order.kind==='MARKET'?hasMarketXenithPaymentConfig():hasXenithPaymentConfig();
    let paymentChannels:Awaited<ReturnType<typeof getXenithPaymentChannelChoices>>=[];
    let paymentChannelStatus:'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready'='not_configured';
    if(configured){
      try{
        const reported=await getXenithPaymentChannels({forceRefresh:true});
        if(reported.length){paymentChannels=await getXenithPaymentChannelChoices(database);paymentChannelStatus=paymentChannels.some(channel=>channel.available!==false)?'ready':'all_disabled'}
        else paymentChannelStatus='no_active_channels';
      }catch{paymentChannelStatus='provider_unavailable'}
    }
    const paymentCreating=order.status==='PENDING_PAYMENT'&&Boolean(paymentId?.startsWith('CREATING:')||legacyAttempt&&!shouldRecover);
    return Response.json({status:order.status,paymentChannels,paymentChannelStatus,selectedMethod:details.ipaymuPaymentMethod??details.ipaymuSelectedMethod??'qris',selectedChannel:details.ipaymuPaymentChannel??details.ipaymuSelectedChannel??'mpm',canChange:order.status==='PENDING_PAYMENT'&&!paymentId&&!paymentCreating,hasActivePayment:order.status==='PENDING_PAYMENT'&&Boolean(paymentId&&!paymentId.startsWith('CREATING:')),paymentCreating,paymentRecovery,activeAttemptCount:Number(details.ipaymuAttemptCount)||1},{headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie'}});
  }catch(error){return errorResponse(error)}
}

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const input=await request.json().catch(()=>({})) as PaymentChoice;
    const hasRequestedMethod=typeof input.paymentMethod==='string'||typeof input.paymentChannel==='string';
    if(hasRequestedMethod&&(typeof input.paymentMethod!=='string'||typeof input.paymentChannel!=='string'))throw new HttpError(400,'Choose a valid payment method.');
    const profile=await user();
    const account=await getCurrentUser();
    if(!account?.email)throw new HttpError(401,'Sign in with an email address to continue.');
    const {id}=await params;
    const database=db();
    const order=await database.prepare(`SELECT o.id,o.kind,o.buyer_id AS buyerId,o.seller_id AS sellerId,o.listing_id AS listingId,o.items,o.details,o.subtotal,o.amount,o.shipping_fee AS shippingFee,o.payment_id AS paymentId,o.status,o.expires_at AS expiresAt,o.updated_at AS updatedAt,o.created_at AS createdAt,l.title FROM checkout_orders o LEFT JOIN listings l ON l.id=o.listing_id WHERE o.id=?`).bind(id).first<Order>();
    if(!order||order.buyerId!==profile.id)throw new HttpError(404,'Checkout was not found.');
    if(order.kind==='MARKET'&&!hasMarketXenithPaymentConfig()||order.kind==='PRO'&&!hasXenithPaymentConfig())throw new HttpError(503,'Checkout is temporarily unavailable.');
    if(order.status!=='PENDING_PAYMENT')throw new HttpError(409,'This checkout is no longer payable.');
    let details:Record<string,unknown>={};
    try{details=JSON.parse(order.details) as Record<string,unknown>}catch{}
    const method=(typeof input.paymentMethod==='string'?input.paymentMethod:typeof details.ipaymuSelectedMethod==='string'?details.ipaymuSelectedMethod:'qris') as 'va'|'cstore'|'qris'|'cc'|'paylater'|'ewallet';
    const rawChannel=typeof input.paymentChannel==='string'?input.paymentChannel:typeof details.ipaymuSelectedChannel==='string'?details.ipaymuSelectedChannel:'QRIS';
    const channel=normalizeXenithChannel(method,rawChannel);
    if(!['va','cstore','qris','cc','paylater','ewallet'].includes(method)||!(/^[A-Za-z0-9._-]{2,32}$/.test(channel)))throw new HttpError(400,'Choose a valid payment method.');
    const existingPaymentExpiry=order.paymentId&&details.ipaymuPaymentMethod?xenithExpiryTimestamp(details.ipaymuPaymentExpiresAt,details.ipaymuPaymentCreatedAt,order.updatedAt):null;
    if(order.paymentId&&!order.paymentId.startsWith('CREATING:')&&existingPaymentExpiry!==null&&existingPaymentExpiry<=Date.now()){
      const state=await getXenithAttemptState(String(details.ipaymuTransactionId??''),order.id);
      if(state==='paid')throw new HttpError(409,'Payment received. Refresh this order while we confirm it.');
      const expirySql=new Date(existingPaymentExpiry).toISOString().slice(0,19).replace('T',' ');
      details.ipaymuExpiredByProviderAt??=new Date().toISOString();
      const expired=await database.prepare("UPDATE checkout_orders SET status='EXPIRED',details=?,expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id=?").bind(JSON.stringify(details),expirySql,order.id,order.paymentId).run();
      if(!expired.meta.changes)throw new HttpError(409,'This order changed while the payment was being checked. Refresh the page.');
      if(order.kind==='MARKET'){
        const title=order.title||'Market order';
        await Promise.all([sendMarketEmail(order.buyerId,'order-expired',title,order.id),...(order.sellerId?[sendMarketEmail(order.sellerId,'order-expired',title,order.id)]:[])]);
      }else if(order.kind==='PRO'){
        await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`);
      }
      throw new HttpError(409,'This checkout has expired. Start a new checkout to continue.');
    }
    if(order.paymentId){
      if(order.paymentId.startsWith('CREATING:'))throw new HttpError(409,'Payment status is still being checked. Refresh this checkout shortly.');
      if(hasRequestedMethod&&(details.ipaymuPaymentMethod!==method||details.ipaymuPaymentChannel!==channel))throw new HttpError(409,'A payment has already started for this order. Wait for it to expire before choosing another method.');
    }
    const effectiveExpiry=order.paymentId&&existingPaymentExpiry!==null?new Date(existingPaymentExpiry).toISOString():order.expiresAt;
    if(effectiveExpiry&&(parseCheckoutTimestamp(effectiveExpiry,'Z')??Infinity)<=Date.now()){
      const expirySql=existingPaymentExpiry!==null?new Date(existingPaymentExpiry).toISOString().slice(0,19).replace('T',' '):effectiveExpiry;
      if(order.paymentId&&details.ipaymuPaymentMethod)details.ipaymuExpiredByProviderAt??=new Date().toISOString();
      const expired=await database.prepare("UPDATE checkout_orders SET status='EXPIRED',details=?,expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS ?").bind(JSON.stringify(details),expirySql,id,order.paymentId).run();
      if(expired.meta.changes&&order.kind==='MARKET'){
        const title=order.title||'Market order';
        await Promise.all([sendMarketEmail(order.buyerId,'order-expired',title,order.id),...(order.sellerId?[sendMarketEmail(order.sellerId,'order-expired',title,order.id)]:[])]);
      }else if(expired.meta.changes&&order.kind==='PRO'){
        await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`);
      }
      throw new HttpError(409,'This checkout has expired. Start a new checkout to continue.');
    }
    const existingUrl=typeof details.ipaymuCheckoutUrl==='string'?details.ipaymuCheckoutUrl:null;
    const existingQrString=typeof details.ipaymuPaymentQrString==='string'?details.ipaymuPaymentQrString:null;
    if(order.paymentId&&existingQrString&&details.ipaymuPaymentMethod==='qris'&&existingPaymentExpiry!==null&&existingPaymentExpiry>Date.now()){
      return Response.json({paymentMethod:'qris',qrImage:`/api/checkout/order/${encodeURIComponent(order.id)}/qris`,qrString:existingQrString,paymentFee:details.ipaymuPaymentFee??null,paymentTotal:order.amount,expiresAt:new Date(existingPaymentExpiry).toISOString(),reused:true});
    }
    if(order.paymentId&&details.ipaymuPaymentMethod&&details.ipaymuPaymentMethod!=='qris')return Response.json({checkoutUrl:existingUrl,paymentMethod:details.ipaymuPaymentMethod,paymentChannel:details.ipaymuPaymentChannel??null,paymentNo:details.ipaymuPaymentNo??null,paymentName:details.ipaymuPaymentName??null,instructionsUrl:details.ipaymuPaymentInstructionsUrl??null,paymentFee:details.ipaymuPaymentFee??null,paymentTotal:xenithPayableTotal(order.amount,details.ipaymuPaymentMethod,details.ipaymuPaymentFee,details.ipaymuPaymentTotal),expiresAt:details.ipaymuPaymentExpiresAt??order.expiresAt,reused:true});

    const baseUrl=process.env.VIVREPLAY_PUBLIC_URL?.trim().replace(/\/$/,'')||'https://vivreplay.com';
    const callbackOrigin=new URL(request.url).origin;
    const paymentMode=getXenithMode();
    const origin=paymentMode==='sandbox'?callbackOrigin:baseUrl;
    const notifyUrl=process.env.XENITH_CALLBACK_URL?.trim()||`${origin}/api/checkout/xenith/callback`;
    let products:OrderItem[]=[];
    if(order.kind==='MARKET'){
      try{products=JSON.parse(order.items) as OrderItem[]}catch{throw new HttpError(500,'The selected cards could not be loaded.');}
      if(!products.length||products.some(item=>!item.printingId||!Number.isInteger(item.quantity)||item.quantity<1||!Number.isSafeInteger(item.unitAmount)||item.unitAmount<0))throw new HttpError(500,'The selected cards could not be loaded.');
    }
    const productLines=order.kind==='PRO'
      ?[{name:'VivrePlay Market Pro',quantity:1,unitPrice:order.amount,description:`Market Pro membership for ${Number(details.durationDays)||0} days`}]
      :order.kind==='CREDITS'
        ?[{name:'VivrePlay Credits',quantity:1,unitPrice:order.amount,description:'VivrePlay IDR Credits top-up'}]
        :order.kind==='BOOST'
          ?[{name:order.title??'VivrePlay Featured Boost',quantity:1,unitPrice:order.amount,description:'Listing Featured Boost'}]
          :[
            ...products.map(item=>{const product=sealedProductById(item.sealedProductId??item.printingId);return product?{name:product.name,quantity:item.quantity,unitPrice:item.unitAmount,description:`${sealedProductKinds[product.kind]} from ${product.setCode}`}:item.generalProduct?{name:order.title??item.generalProduct.model??'Market item',quantity:item.quantity,unitPrice:item.unitAmount,description:'Market item'}:{name:item.printingId,quantity:item.quantity,unitPrice:item.unitAmount,description:`Trading card ${item.printingId}`}}),
            ...(order.shippingFee>0?[{name:'Delivery',quantity:1,unitPrice:order.shippingFee,description:'Courier delivery for this Market order'}]:[]),
          ];
    let buyerServiceFee=order.kind==='MARKET'&&Number.isSafeInteger(details.marketBuyerFeeAmount)?Number(details.marketBuyerFeeAmount):0;
    const shippingDiscount=order.kind==='MARKET'&&Number.isSafeInteger(details.marketProShippingDiscount)?Number(details.marketProShippingDiscount):0;
    const promoDiscount=order.kind==='MARKET'&&Number.isSafeInteger(details.promoDiscountAmount)?Number(details.promoDiscountAmount):0;
    const creditsApplied=order.kind==='MARKET'&&Number.isSafeInteger(details.creditsApplied)?Number(details.creditsApplied):0;
    // The order's saved subtotal and delivery fee are the checkout snapshot. Rebuilding
    // the total from card lines can drift for grouped or repriced listings, even though
    // the amount shown to the buyer is still correct.
    if(order.kind==='MARKET'){
      const savedFee=order.amount-order.subtotal-order.shippingFee+shippingDiscount+promoDiscount+creditsApplied;
      if(!Number.isSafeInteger(savedFee)||savedFee<0)throw new HttpError(409,'This order needs to be refreshed before payment.');
      if(savedFee!==buyerServiceFee){
        buyerServiceFee=savedFee;
        details.marketBuyerFeeAmount=savedFee;
        await database.prepare("UPDATE checkout_orders SET details=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS NULL").bind(JSON.stringify(details),id).run();
      }
    }
    const total=order.kind==='MARKET'
      ?Math.max(0,order.subtotal+order.shippingFee-shippingDiscount+buyerServiceFee-promoDiscount-creditsApplied)
      :productLines.reduce((sum,item)=>sum+item.quantity*item.unitPrice,0);
    if(total!==order.amount)throw new HttpError(409,'This order needs to be refreshed before payment.');
    const availableChannels=await getEnabledXenithPaymentChannels(database,{forceRefresh:true}).catch(()=>{throw new HttpError(503,'Payment options could not be refreshed. Try again shortly.');});
    if(!availableChannels.some(option=>option.method===method&&option.channel.toLowerCase()===channel.toLowerCase()))throw new HttpError(409,'This payment method is no longer available. Choose an active option at checkout.');
    const selectedChannel=availableChannels.find(option=>option.method===method&&option.channel.toLowerCase()===channel.toLowerCase())!;
    details.ipaymuCheckoutExpiresAt??=xenithCheckoutExpiresAt(order.expiresAt,order.createdAt);
    details.ipaymuSelectedMethod=method;
    details.ipaymuSelectedChannel=selectedChannel.channel;
    details.ipaymuSelectedName=selectedChannel.name;
    details.ipaymuSelectedLogo=selectedChannel.logo;
    delete details.ipaymuPaymentRecoveryCheckedAt;
    details.ipaymuPaymentStartAttemptAt=new Date().toISOString();
    const name=typeof details.customerName==='string'?details.customerName:typeof details.recipientName==='string'?details.recipientName:profile.display_name||'VivrePlay customer';
    const phone=typeof details.customerPhone==='string'?details.customerPhone:typeof details.phone==='string'?details.phone:'';
    const paymentClaim=`CREATING:${crypto.randomUUID()}`;
    const claimed=await database.prepare("UPDATE checkout_orders SET payment_id=?,details=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS NULL").bind(paymentClaim,JSON.stringify(details),id).run();
    if(!claimed.meta.changes)throw new HttpError(409,'This order is already being paid or has changed. Refresh to check its status.');
    let payment: {checkoutUrl:string|null;sessionId:string;transactionId:string;paymentMethod:string;paymentChannel:string;paymentNo:string|null;paymentName:string|null;instructionsUrl:string|null;qrImage:string|null;qrString:string|null;fee:number|null;total:number;paymentCreatedAt:string;expiresAt:string};
    try{
      payment=await createXenithPayin({
        orderId:order.id,
        amount:order.amount,
        buyer:{id:profile.id,name,email:account.email,phone},
        returnUrl:`${origin}/checkout/order/${encodeURIComponent(order.id)}`,
        notifyUrl,
        method,
        channel:selectedChannel.channel,
        description:productLines[0]?.name??`VivrePlay Order ${order.id.slice(0,8)}`,
      });
    }catch(error){
      console.error('xenith_payment_start_needs_reconciliation',{orderId:id,error:error instanceof Error?error.message:'unknown'});
      const providerWait=error instanceof Error&&(/(?:timeout|timed out|aborted|fetch failed|network)/i.test(error.message)||error.name==='TimeoutError'||error.name==='AbortError');
      const outcome=error instanceof XenithPaymentStartError?error.outcome:providerWait?'unknown':'rejected';
      if(outcome==='rejected'){
        if(order.kind==='PRO'){
          await database.prepare("DELETE FROM checkout_orders WHERE id=? AND kind='PRO' AND status='PENDING_PAYMENT' AND payment_id=?").bind(id,paymentClaim).run();
        }else{
          const clearedDetails=clearXenithPaymentAttempt(details);
          const checkoutExpiry=xenithCheckoutExpiresAt(details.ipaymuCheckoutExpiresAt,order.createdAt);
          await database.prepare("UPDATE checkout_orders SET payment_id=NULL,details=?,expires_at=COALESCE(?,expires_at),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id=?").bind(JSON.stringify(clearedDetails),checkoutExpiry,id,paymentClaim).run();
        }
      }
      const message=outcome==='unknown'
        ?'The payment provider is taking longer than expected. We’re checking this request before you try another method.'
        :error instanceof Error?error.message:'We couldn’t start this payment. Choose another method or try again later.';
      throw new HttpError(outcome==='unknown'?504:502,message);
    }
    details.ipaymuPaymentMethod=payment.paymentMethod;
    details.ipaymuPaymentChannel=payment.paymentChannel;
    details.ipaymuPaymentName=details.ipaymuSelectedName??payment.paymentName??payment.paymentChannel.toUpperCase();
    details.ipaymuPaymentNo=payment.paymentNo;
    details.ipaymuPaymentInstructionsUrl=payment.instructionsUrl;
    details.ipaymuCheckoutUrl=payment.checkoutUrl;
    details.ipaymuPaymentQrImage=payment.qrImage;
    details.ipaymuPaymentQrString=payment.qrString;
    details.ipaymuTransactionId=payment.transactionId;
    details.ipaymuSessionId=payment.sessionId;
    details.ipaymuPaymentFee=payment.fee;
    details.ipaymuPaymentTotal=payment.paymentMethod==='qris'?order.amount:Math.max(payment.total,order.amount+(payment.fee??0));
    details.ipaymuPaymentCreatedAt=payment.paymentCreatedAt;
    details.ipaymuPaymentExpiresAt=payment.expiresAt;
    details.ipaymuMode=paymentMode;
    delete details.ipaymuPaymentStartAttemptAt;
    const paymentId=payment.sessionId;
    if(!paymentId){await database.prepare("UPDATE checkout_orders SET payment_id=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id=?").bind(id,paymentClaim).run();throw new HttpError(502,'Could not start payment. Please try again.');}
    const paymentExpirySql=payment.expiresAt?new Date(payment.expiresAt).toISOString().slice(0,19).replace('T',' '):order.expiresAt;
    const updated=await database.prepare("UPDATE checkout_orders SET payment_id=?,details=?,expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS ?").bind(paymentId,JSON.stringify(details),paymentExpirySql,id,paymentClaim).run();
    if(updated.meta.changes&&order.kind==='PRO')await sendMarketEmailOnce(order.buyerId,'pro-payment-pending','Market Pro',order.id,`payment-pending:${order.id}`).catch(error=>console.error('market_pro_payment_email_failed',{orderId:order.id,error:error instanceof Error?error.message:'unknown'}));
    if(!updated.meta.changes){
      const latest=await database.prepare('SELECT payment_id AS paymentId,details FROM checkout_orders WHERE id=?').bind(id).first<{paymentId:string|null;details:string}>();
      let latestDetails:Record<string,unknown>={};try{latestDetails=JSON.parse(latest?.details??'{}') as Record<string,unknown>}catch{}
      if(latest?.paymentId&&typeof latestDetails.ipaymuPaymentQrString==='string'){
        return Response.json({paymentMethod:'qris',qrImage:`/api/checkout/order/${encodeURIComponent(order.id)}/qris`,qrString:latestDetails.ipaymuPaymentQrString??null,paymentFee:latestDetails.ipaymuPaymentFee??null,paymentTotal:order.amount,expiresAt:latestDetails.ipaymuPaymentExpiresAt??null,reused:true});
      }
      if(latest?.paymentId&&typeof latestDetails.ipaymuPaymentMethod==='string')return Response.json({checkoutUrl:latestDetails.ipaymuCheckoutUrl??null,paymentMethod:latestDetails.ipaymuPaymentMethod,paymentChannel:latestDetails.ipaymuPaymentChannel??null,paymentNo:latestDetails.ipaymuPaymentNo??null,paymentName:latestDetails.ipaymuPaymentName??null,instructionsUrl:latestDetails.ipaymuPaymentInstructionsUrl??null,paymentFee:latestDetails.ipaymuPaymentFee??null,paymentTotal:xenithPayableTotal(order.amount,latestDetails.ipaymuPaymentMethod,latestDetails.ipaymuPaymentFee,latestDetails.ipaymuPaymentTotal),expiresAt:latestDetails.ipaymuPaymentExpiresAt??null,reused:true});
      throw new HttpError(409,'This checkout has already been updated. Refresh the page.');
    }
    return Response.json({paymentMethod:payment.paymentMethod,paymentChannel:payment.paymentChannel,qrImage:(payment.qrImage||payment.qrString)?`/api/checkout/order/${encodeURIComponent(order.id)}/qris`:null,qrString:payment.qrString,paymentNo:payment.paymentNo,paymentName:details.ipaymuPaymentName,instructionsUrl:payment.instructionsUrl,checkoutUrl:payment.checkoutUrl,paymentFee:payment.fee,paymentTotal:details.ipaymuPaymentTotal,expiresAt:payment.expiresAt,reused:false});
  }catch(error){return errorResponse(error)}
}
