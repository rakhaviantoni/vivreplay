import {db,errorResponse,user,HttpError} from '@/lib/server/store';
import {sendMarketEmail,sendMarketEmailOnce} from '@/lib/server/market-notifications';
import {completeDeliveredMarketOrder} from '@/lib/server/market-order-fulfillment';
import {marketCardThumbnails} from '@/lib/server/market-card-thumbnails';
import {clearXenithPaymentAttempt,getXenithMode,getXenithPayinDetail,xenithCheckoutExpiresAt,xenithExpiryTimestamp,xenithPayableTotal,parseCheckoutTimestamp} from '@/lib/server/xenith';
import {marketShippingDeadline} from '@/lib/market/shipping-deadline';

type OrderRow={id:string;kind:string;buyerId:string;sellerId:string|null;listingId:string|null;items:string;details:string;subtotal:number;sellerNetAmount:number|null;shippingFee:number;amount:number;currency:string;paymentId:string|null;status:string;expiresAt:string|null;createdAt:string|null;updatedAt:string|null;paidAt:string|null;title:string|null;deliveredAt:string|null;disputeStatus:string|null;trackingId:string|null};

export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const profile=await user();
    const {id}=await params;
    const database=db();
    const order=await database.prepare(`SELECT o.id,o.kind,o.buyer_id AS buyerId,o.seller_id AS sellerId,o.listing_id AS listingId,o.items,o.details,o.subtotal,o.seller_net_amount AS sellerNetAmount,o.shipping_fee AS shippingFee,o.amount,o.currency,o.payment_id AS paymentId,o.status,o.expires_at AS expiresAt,o.created_at AS createdAt,o.updated_at AS updatedAt,o.paid_at AS paidAt,o.delivered_at AS deliveredAt,(SELECT status FROM market_disputes d WHERE d.order_id=o.id) AS disputeStatus,o.biteship_tracking_id AS trackingId,o.shipping_waybill_id AS waybillId,o.shipping_tracking_url AS trackingUrl,l.title FROM checkout_orders o LEFT JOIN listings l ON l.id=o.listing_id WHERE o.id=?`).bind(id).first<OrderRow&{waybillId:string|null;trackingUrl:string|null}>();
    if(!order||(order.buyerId!==profile.id&&order.sellerId!==profile.id))throw new HttpError(404,'Checkout was not found.');
    if(order.kind==='MARKET'&&order.status==='SHIPPED'&&order.deliveredAt){
      const completed=await completeDeliveredMarketOrder(order.id,order.buyerId,true);
      if(completed.completed)order.status=completed.status;
    }
    const viewerRole=order.buyerId===profile.id?'buyer':'seller';

    let items:unknown[]=[];let details:Record<string,unknown>={};
    try{items=JSON.parse(order.items) as unknown[]}catch{}
    try{const parsed=JSON.parse(order.details) as unknown;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))details=parsed as Record<string,unknown>}catch{}
    let paymentAwaitingConfirmation=details.ipaymuPaymentAwaitingConfirmation===true;
    const recordedAttemptCount=Number(details.ipaymuAttemptCount)||1;
    const lastAttemptStatusCheck=Date.parse(String(details.ipaymuAttemptStatusCheckedAt??''));
    const attemptIds=[...new Set([
      ...(Array.isArray(details.ipaymuActiveTransactionIds)?details.ipaymuActiveTransactionIds.map(String):[]),
      String(details.ipaymuTransactionId??''),
      String(order.paymentId??''),
    ].filter(value=>value.startsWith('payin-')))].slice(0,5);
    const paymentDetailsMissing=Boolean(order.paymentId&&details.ipaymuPaymentMethod!=='qris'&&!details.ipaymuCheckoutUrl&&!details.ipaymuPaymentNo);
    const attemptStatusRefreshDue=!Number.isFinite(lastAttemptStatusCheck)||Date.now()-lastAttemptStatusCheck>(paymentDetailsMissing?10_000:30_000);
    if(viewerRole==='buyer'&&order.status==='PENDING_PAYMENT'&&attemptIds.length>0&&attemptStatusRefreshDue){
      try{
        const originalPaymentId=order.paymentId;
        const attempts=await Promise.all(attemptIds.map(async transactionId=>{
          try{
            const gateway=await getXenithPayinDetail(transactionId);
            const rawStatus=String(gateway.status??'').toUpperCase();
            if(!rawStatus||(gateway.referenceCode&&String(gateway.referenceCode)!==order.id))return null;
            return {transactionId,gateway,rawStatus};
          }catch{return null}
        }));
        if(attempts.every((attempt):attempt is NonNullable<typeof attempt>=>attempt!==null)){
          const successfulAttempt=attempts.find(attempt=>attempt.rawStatus==='SUCCESS');
          const pendingAttempts=attempts.filter(attempt=>attempt.rawStatus==='PENDING');
          const currentAttempt=pendingAttempts.find(attempt=>attempt.transactionId===String(details.ipaymuTransactionId??''));
          const selectedAttempt=successfulAttempt??currentAttempt??pendingAttempts[0]??null;
          details.ipaymuAttemptStatusCheckedAt=new Date().toISOString();
          details.ipaymuAttemptCount=successfulAttempt?1:pendingAttempts.length;
          details.ipaymuActiveTransactionIds=successfulAttempt?[successfulAttempt.transactionId]:pendingAttempts.map(attempt=>attempt.transactionId);
          paymentAwaitingConfirmation=Boolean(successfulAttempt);
          details.ipaymuPaymentAwaitingConfirmation=paymentAwaitingConfirmation;
          if(selectedAttempt){
            const {gateway,transactionId}=selectedAttempt;
            const rawMethod=String(gateway.paymentMethod??'').toUpperCase();
            const method=rawMethod==='QR_CODE'?'qris':rawMethod==='VIRTUAL_ACCOUNT'?'va':rawMethod==='EWALLET'?'ewallet':rawMethod==='CREDIT_CARD'?'cc':String(details.ipaymuPaymentMethod??'qris').toLowerCase();
            const channel=String(gateway.paymentChannel??details.ipaymuPaymentChannel??'QRIS');
            const codeType=String(gateway.paymentCodeType??'').toUpperCase();
            const paymentCode=typeof gateway.paymentCode==='string'?gateway.paymentCode:'';
            details.ipaymuPaymentMethod=method||details.ipaymuPaymentMethod;
            details.ipaymuPaymentChannel=channel||details.ipaymuPaymentChannel;
            details.ipaymuPaymentName=String(details.ipaymuSelectedName??details.ipaymuPaymentName??channel);
            details.ipaymuPaymentNo=codeType==='ACCOUNT_NUMBER'&&paymentCode?paymentCode:details.ipaymuPaymentNo??null;
            details.ipaymuPaymentQrString=(codeType==='QR_TEXT'||method==='qris')&&paymentCode?paymentCode:details.ipaymuPaymentQrString??null;
            details.ipaymuCheckoutUrl=codeType==='PAYMENT_LINK'&&paymentCode?paymentCode:details.ipaymuCheckoutUrl??null;
            details.ipaymuTransactionId=transactionId;
            details.ipaymuSessionId=transactionId;
            details.ipaymuPaymentFee=Number.isFinite(Number(gateway.feeAmount))?Math.round(Number(gateway.feeAmount)):null;
            details.ipaymuPaymentTotal=xenithPayableTotal(order.amount,method,details.ipaymuPaymentFee,gateway.paymentAmount);
            details.ipaymuPaymentCreatedAt=gateway.createdTime??details.ipaymuPaymentCreatedAt;
            details.ipaymuPaymentExpiresAt=gateway.expirationTime??details.ipaymuPaymentExpiresAt;
            details.ipaymuMode=getXenithMode();
            order.paymentId=transactionId;
            if(gateway.expirationTime)order.expiresAt=String(gateway.expirationTime);
          }else{
            const expiredAttempt=attempts.find(attempt=>attempt.rawStatus==='EXPIRED');
            paymentAwaitingConfirmation=false;
            if(expiredAttempt){
              details.ipaymuPaymentAwaitingConfirmation=false;
              details.ipaymuExpiredByProviderAt=new Date().toISOString();
              details.ipaymuPaymentExpiresAt=expiredAttempt.gateway.expirationTime??details.ipaymuPaymentExpiresAt;
              order.status='EXPIRED';
              order.expiresAt=String(details.ipaymuPaymentExpiresAt??new Date().toISOString());
            }else{
              details=clearXenithPaymentAttempt(details);
              order.paymentId=null;
              const checkoutExpiry=xenithCheckoutExpiresAt(details.ipaymuCheckoutExpiresAt,order.createdAt);
              if(checkoutExpiry)order.expiresAt=checkoutExpiry;
            }
          }
          const saved=await database.prepare("UPDATE checkout_orders SET status=?,payment_id=?,details=?,expires_at=COALESCE(?,expires_at),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS ?").bind(order.status,order.paymentId,JSON.stringify(details),selectedAttempt?.gateway.expirationTime??order.expiresAt??null,order.id,originalPaymentId).run();
          if(!saved.meta.changes){
            const latest=await database.prepare('SELECT payment_id AS paymentId FROM checkout_orders WHERE id=?').bind(order.id).first<{paymentId:string|null}>();
            order.paymentId=latest?.paymentId??order.paymentId;
          }else if(order.status==='EXPIRED'&&order.kind==='MARKET'){
            const title=order.title||'Market order';
            await Promise.all([sendMarketEmail(order.buyerId,'order-expired',title,order.id),...(order.sellerId?[sendMarketEmail(order.sellerId,'order-expired',title,order.id)]:[])]);
          }else if(order.status==='EXPIRED'&&order.kind==='PRO'){
            await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`);
          }
        }
      }catch(error){console.error('xenith_attempt_status_refresh_failed',{orderId:order.id,error:error instanceof Error?error.message:'unknown'})}
    }
    const paymentExpiry=order.paymentId&&details.ipaymuPaymentMethod?xenithExpiryTimestamp(details.ipaymuPaymentExpiresAt,details.ipaymuPaymentCreatedAt,order.updatedAt):null;
    const paymentExpiresAt=paymentExpiry===null?null:new Date(paymentExpiry).toISOString();
    // Earlier versions closed QRIS orders after the image's five-minute window.
    // Restore one of those orders only while iPaymu's transaction deadline is
    // still ahead and the original listing can safely cover every reserved copy.
    if(order.status==='EXPIRED'&&order.kind==='MARKET'&&order.paymentId&&!details.ipaymuExpiredByProviderAt&&paymentExpiry!==null&&paymentExpiry>Date.now()){
      const deadline=new Date(paymentExpiry).toISOString().slice(0,19).replace('T',' ');
      const reopened=await database.prepare(`UPDATE checkout_orders SET status='PENDING_PAYMENT',expires_at=?,updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND kind='MARKET' AND status='EXPIRED' AND payment_id IS NOT NULL
        AND EXISTS(
          SELECT 1 FROM listings l WHERE l.id=checkout_orders.listing_id AND l.status='ACTIVE'
            AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)
            AND NOT EXISTS(
              SELECT 1 FROM json_each(checkout_orders.items) mine
              WHERE CAST(json_extract(mine.value,'$.quantity') AS INTEGER)<1
                OR CAST(json_extract(mine.value,'$.quantity') AS INTEGER)+COALESCE((
                  SELECT SUM(CAST(json_extract(theirs.value,'$.quantity') AS INTEGER))
                  FROM checkout_orders other,json_each(other.items) theirs
                  WHERE other.id<>checkout_orders.id AND other.listing_id=checkout_orders.listing_id AND other.kind='MARKET'
                    AND (other.status='PROCESSING' OR (other.status='PENDING_PAYMENT' AND other.expires_at>CURRENT_TIMESTAMP))
                    AND ((json_extract(mine.value,'$.instanceId') IS NOT NULL AND json_extract(theirs.value,'$.instanceId')=json_extract(mine.value,'$.instanceId'))
                      OR (json_extract(mine.value,'$.instanceId') IS NULL AND json_extract(theirs.value,'$.instanceId') IS NULL AND json_extract(theirs.value,'$.printingId')=json_extract(mine.value,'$.printingId')))
                ),0)>COALESCE((
                  SELECT CAST(json_extract(stock.value,'$.quantity') AS INTEGER) FROM json_each(l.items) stock
                  WHERE ((json_extract(mine.value,'$.instanceId') IS NOT NULL AND json_extract(stock.value,'$.instanceId')=json_extract(mine.value,'$.instanceId'))
                    OR (json_extract(mine.value,'$.instanceId') IS NULL AND json_extract(stock.value,'$.instanceId') IS NULL AND json_extract(stock.value,'$.printingId')=json_extract(mine.value,'$.printingId')))
                  LIMIT 1
                ),l.quantity)
            )
        )`).bind(deadline,id).run();
      if(reopened.meta.changes)order.status='PENDING_PAYMENT';
    }
    let effectiveExpiry=paymentExpiresAt??order.expiresAt;
    if(order.status==='PENDING_PAYMENT'&&paymentExpiresAt){
      const providerExpirySql=new Date(paymentExpiry!).toISOString().slice(0,19).replace('T',' ');
      await database.prepare("UPDATE checkout_orders SET expires_at=? WHERE id=? AND status='PENDING_PAYMENT' AND payment_id IS NOT NULL").bind(providerExpirySql,id).run();
      effectiveExpiry=providerExpirySql;
    }
    if(order.status==='PENDING_PAYMENT'&&!order.paymentId?.startsWith('CREATING:')&&effectiveExpiry&&(parseCheckoutTimestamp(effectiveExpiry,'Z')??Infinity)<=Date.now()){
      const expirySql=paymentExpiresAt?new Date(paymentExpiry!).toISOString().slice(0,19).replace('T',' '):effectiveExpiry;
      details.ipaymuExpiredByProviderAt??=new Date().toISOString();
      const expired=await database.prepare("UPDATE checkout_orders SET status='EXPIRED',expires_at=?,details=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING_PAYMENT'").bind(expirySql,JSON.stringify(details),id).run();
      if(expired.meta.changes){
        order.status='EXPIRED';
        if(order.kind==='MARKET'){
          const title=order.title||'Market order';
          await Promise.all([sendMarketEmail(order.buyerId,'order-expired',title,order.id),...(order.sellerId?[sendMarketEmail(order.sellerId,'order-expired',title,order.id)]:[])]);
        }else if(order.kind==='PRO'){
          await sendMarketEmailOnce(order.buyerId,'pro-payment-expired','Market Pro',order.id,`payment-expired:${order.id}`);
        }
      }
    }
    const marketFeePercent=typeof details.marketFeePercent==='number'?details.marketFeePercent:order.subtotal>0?Math.max(0,Math.round((order.subtotal-(order.sellerNetAmount??order.subtotal))*10000/order.subtotal)/100):0;
    const marketSellerTier=details.marketSellerTier==='pro'?'pro':details.marketSellerTier==='free'?'free':null;
    const marketStandardFeePercent=typeof details.marketStandardFeePercent==='number'?details.marketStandardFeePercent:null;
    const marketBuyerFeePercent=viewerRole==='buyer'&&typeof details.marketBuyerFeePercent==='number'?details.marketBuyerFeePercent:0;
    const marketBuyerFeeAmount=viewerRole==='buyer'&&typeof details.marketBuyerFeeAmount==='number'?details.marketBuyerFeeAmount:0;
    const buyerFeeWaiverReason=typeof details.buyerFeeWaiverReason==='string'?details.buyerFeeWaiverReason:null;
    const sellerCoveredBuyerFee=viewerRole==='seller'&&typeof details.sellerCoveredBuyerFee==='number'?details.sellerCoveredBuyerFee:0;
    const marketDisputeRefund=details.marketDisputeResolution&&typeof details.marketDisputeResolution==='object'?details.marketDisputeResolution as {refundAmount?:unknown;shippingRefund?:unknown}:null;
    const disputeRefundAmount=typeof marketDisputeRefund?.refundAmount==='number'?marketDisputeRefund.refundAmount:0;
    const disputeShippingRefund=typeof marketDisputeRefund?.shippingRefund==='number'?marketDisputeRefund.shippingRefund:0;
    const shippingStatusAllowsAddress=['PAID','SHIPPED','RECEIVED','COMPLETED','FULFILLED','PROCESSING'].includes(order.status);
    const canViewShipping=(viewerRole==='seller'&&shippingStatusAllowsAddress)||viewerRole==='buyer';
    const shipping=canViewShipping?{recipientName:details.recipientName,addressLine:details.addressLine,city:details.city,postalCode:details.postalCode,phone:details.phone,label:details.shippingLabel,courierName:details.courierName,courierCode:details.courierCode,courierServiceName:details.courierServiceName,shippingMethod:details.shippingMethod==='manual'?'manual':'biteship',shippingNote:details.shippingMethod==='manual'?null:typeof details.shippingNote==='string'?details.shippingNote:null,availableCollectionMethods:Array.isArray(details.availableCollectionMethods)?details.availableCollectionMethods.filter((method):method is string=>method==='pickup'||method==='drop_off'):['pickup'],collectionMethod:details.collectionMethod==='drop_off'?'drop_off':details.collectionMethod==='pickup'?'pickup':null,trackingStatus:details.trackingStatus,trackingHistory:Array.isArray(details.trackingHistory)?details.trackingHistory:[],waybillId:order.waybillId,trackingUrl:order.trackingUrl}:null;
    const printingIds=items.flatMap(item=>item&&typeof item==='object'&&typeof (item as {printingId?:unknown}).printingId==='string'?[(item as {printingId:string}).printingId]:[]);
    const cards=await marketCardThumbnails(printingIds);
    const sourceIds=[...new Set(items.flatMap(item=>item&&typeof item==='object'&&typeof (item as {listingId?:unknown}).listingId==='string'?[(item as {listingId:string}).listingId]:[]))];
    const sourceTitles=new Map<string,string>();if(sourceIds.length){const sources=await database.prepare(`SELECT id,title FROM listings WHERE id IN (${sourceIds.map(()=>'?').join(',')})`).bind(...sourceIds).all<{id:string;title:string}>();for(const source of sources.results)sourceTitles.set(source.id,source.title);}
    const orderItems=items.map(item=>{if(!item||typeof item!=='object')return item;const entry=item as Record<string,unknown>;const photoIds=Array.isArray(entry.photoIds)?entry.photoIds.filter((value):value is string=>typeof value==='string'):[];return {...entry,listingId:entry.listingId??order.listingId,listingTitle:sourceTitles.get(String(entry.listingId??order.listingId))??order.title,photoUrls:photoIds.map(photoId=>`/api/market/product-photos/${encodeURIComponent(photoId)}`),card:cards.get(String(entry.printingId??''))??null};});
    const cartListingTitles=sourceIds.map(sourceId=>sourceTitles.get(sourceId)).filter((title):title is string=>Boolean(title));
    const displayTitle=cartListingTitles.length>1?`${cartListingTitles.slice(0,2).join(' + ')}${cartListingTitles.length>2?` + ${cartListingTitles.length-2} more listings`:''}`:order.title??'Market order';
    const paymentExpired=Boolean(order.paymentId&&details.ipaymuPaymentMethod)&&(order.status!=='PENDING_PAYMENT'||paymentExpiry===null||paymentExpiry<=Date.now());
    const paymentTotal=xenithPayableTotal(order.amount,details.ipaymuPaymentMethod,details.ipaymuPaymentFee,details.ipaymuPaymentTotal);
    const paymentMode=details.ipaymuMode??getXenithMode();
    const hasQrCode=(typeof details.ipaymuPaymentQrString==='string'&&details.ipaymuPaymentQrString.trim().length>0)||(typeof details.ipaymuPaymentQrImage==='string'&&details.ipaymuPaymentQrImage.trim().length>0);
    const paymentQrImage=viewerRole==='buyer'&&!paymentExpired&&details.ipaymuPaymentMethod==='qris'&&hasQrCode?`/api/checkout/order/${encodeURIComponent(order.id)}/qris`:null;
    const recoveryCheck=order.status==='PENDING_PAYMENT'&&!order.paymentId&&typeof details.ipaymuPaymentStartAttemptAt==='string'&&!details.ipaymuPaymentRecoveryCheckedAt;
    const paymentCreating=order.status==='PENDING_PAYMENT'&&Boolean(order.paymentId?.startsWith('CREATING:')||recoveryCheck);
    const hasActivePayment=order.status==='PENDING_PAYMENT'&&Boolean(order.paymentId&&!paymentCreating);
    const paymentNeedsHelp=hasActivePayment&&!paymentAwaitingConfirmation&&details.ipaymuPaymentMethod!=='qris'&&!details.ipaymuCheckoutUrl&&!details.ipaymuPaymentNo;
    const canCancel=order.kind==='MARKET'&&order.status==='PENDING_PAYMENT'&&!order.paymentId&&(!order.expiresAt||(parseCheckoutTimestamp(order.expiresAt,'Z')??-Infinity)>Date.now());
    const manualShippingReimbursement=viewerRole==='seller'&&details.shippingMethod==='manual'?Math.max(0,order.shippingFee-(typeof details.marketProShippingDiscount==='number'?details.marketProShippingDiscount:0)-disputeShippingRefund):0;
    const response=Response.json({id:order.id,kind:order.kind,status:order.status,viewerRole,shippingDeadline:order.kind==='MARKET'&&order.status==='PAID'?marketShippingDeadline(order.paidAt):null,listingId:order.listingId,title:order.kind==='PRO'?'VivrePlay Market Pro':displayTitle,membershipDurationDays:order.kind==='PRO'&&Number.isInteger(Number(details.durationDays))?Number(details.durationDays):null,items:orderItems,details:{},shipping,sellerNetAmount:order.sellerNetAmount,manualShippingReimbursement,marketFeePercent,marketSellerTier,marketStandardFeePercent,marketBuyerFeePercent,marketBuyerFeeAmount,buyerFeeWaiverReason,sellerCoveredBuyerFee,disputeRefundAmount,disputeShippingRefund,shippingDiscount:viewerRole==='buyer'&&typeof details.marketProShippingDiscount==='number'?details.marketProShippingDiscount:0,trackingId:order.trackingId,waybillId:order.waybillId,trackingUrl:order.trackingUrl,deliveredAt:order.deliveredAt,disputeStatus:order.disputeStatus,checkoutUrl:viewerRole==='buyer'&&!paymentExpired&&typeof details.ipaymuCheckoutUrl==='string'?details.ipaymuCheckoutUrl:null,paymentMethod:viewerRole==='buyer'?details.ipaymuPaymentMethod??details.ipaymuSelectedMethod??null:null,paymentChannel:viewerRole==='buyer'?details.ipaymuPaymentChannel??details.ipaymuSelectedChannel??null:null,paymentName:viewerRole==='buyer'?details.ipaymuPaymentName??details.ipaymuSelectedName??null:null,paymentNo:viewerRole==='buyer'&&!paymentExpired?details.ipaymuPaymentNo??null:null,paymentInstructionsUrl:viewerRole==='buyer'?details.ipaymuPaymentInstructionsUrl??null:null,paymentMode:paymentMode==='sandbox'?'sandbox':'production',paymentFee:viewerRole==='buyer'&&typeof details.ipaymuPaymentFee==='number'?details.ipaymuPaymentFee:null,paymentTotal:viewerRole==='buyer'?paymentTotal:order.amount,paymentExpiresAt:paymentExpiresAt,paymentExpired,paymentQrImage,paymentQrString:viewerRole==='buyer'&&!paymentExpired&&typeof details.ipaymuPaymentQrString==='string'?details.ipaymuPaymentQrString:null,canCancel,paymentCreating,hasActivePayment,paymentNeedsHelp,paymentAwaitingConfirmation,activeAttemptCount:Number(details.ipaymuAttemptCount)||1,subtotal:order.subtotal,shippingFee:order.shippingFee,amount:order.amount,currency:order.currency,expiresAt:effectiveExpiry});response.headers.set('Cache-Control','private, no-store, max-age=0');return response;
  }catch(error){return errorResponse(error)}
}

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const profile=await user();
    const {id}=await params;
    const result=await completeDeliveredMarketOrder(id,profile.id);
    return Response.json({ok:true,status:result.status});
  }catch(error){return errorResponse(error)}
}
