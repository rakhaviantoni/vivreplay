import {enabledShippingCouriers} from '@/lib/shipping/couriers';
import {z} from 'zod';
import {db,ensureListingGlobalSchema,errorResponse,guard,user,HttpError} from '@/lib/server/store';
import {convertMoney} from '@/lib/market/global';
import {getCurrentUser} from '@/lib/server/auth';
import {getEnabledXenithPaymentChannels,getXenithPaymentChannelChoices,getXenithMode,getXenithPaymentChannels,hasMarketXenithPaymentConfig,normalizeXenithChannel} from '@/lib/server/xenith';
import {biteshipDestination,isBiteshipAreaId} from '@/lib/shipping/biteship-area';
import {marketParcel} from '@/lib/market/sealed-products';
import {shippingRateOptions} from '@/lib/server/shipping-quote-cache';
import {fetchMarketPolicies,MARKET_BUYER_FEE_CAP,calculateBuyerServiceFee,calculateEffectiveBuyerFee,calculateSellerServiceFee,getMarketBuyerFeeCap,MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH,MARKET_PRO_SHIPPING_VOUCHERS_PER_YEAR,MARKET_PRO_SHIPPING_VOUCHER_SHARE,MARKET_PRO_SHIPPING_VOUCHER_CAP} from '@/lib/market/policy';
import {syncSocialListingStage} from '@/lib/server/postforme';
import {getCreditWallet,spendCredits} from '@/lib/server/credits';
import {previewCheckoutPromo} from '@/lib/server/credit-promos';
import {fulfillCheckoutOrder} from '@/lib/server/checkout-orders';

const checkoutItem=z.object({printingId:z.string().min(1),quantity:z.number().int().positive().max(99),sealedProductId:z.string().optional(),parcel:z.object({weight:z.number().int().positive(),length:z.number().int().positive(),width:z.number().int().positive(),height:z.number().int().positive()}).optional()});
const intlRecipientSchema=z.object({
  recipientName:z.string().trim().min(2).max(80),
  country:z.string().trim().min(2).max(60),
  addressLine:z.string().trim().min(4).max(240),
  city:z.string().trim().min(2).max(80),
  postalCode:z.string().trim().min(2).max(20),
  phone:z.string().trim().min(5).max(30),
});
const schema=z.object({listingId:z.string().min(1),offerId:z.string().min(1).optional(),items:z.array(checkoutItem.extend({listingId:z.string().optional()})).min(1).max(600),lines:z.array(z.object({listingId:z.string().min(1),items:z.array(checkoutItem).min(1).max(60)})).max(10).optional(),shippingMode:z.enum(['DOMESTIC_BITESHIP','INTERNATIONAL_FLAT']).default('DOMESTIC_BITESHIP'),intlRecipient:intlRecipientSchema.optional(),courierName:z.string().min(1).optional(),courierServiceName:z.string().min(1).optional(),courierCode:z.string().min(1).optional(),courierServiceCode:z.string().min(1).optional(),courierType:z.string().min(1).optional(),shippingFee:z.number().int().nonnegative().optional(),shippingInsurance:z.boolean().default(false),useShippingVoucher:z.boolean().default(true),payWithCredits:z.boolean().optional(),applyCredits:z.boolean().optional(),promoCode:z.string().trim().max(32).optional(),paymentMethod:z.enum(['va','cstore','qris','cc','paylater','ewallet']).default('qris'),paymentChannel:z.string().regex(/^[A-Za-z0-9._-]{2,32}$/).default('QRIS')});
type BundleEntry={instanceId?:string;printingId:string;sealedProductId?:string;parcel?:{weight:number;length:number;width:number;height:number};photoIds?:string[];notes?:string;quantity:number;condition?:string;unitAmount:number;listingId?:string;productType?:string;generalProduct?:{category:string;brand?:string;model?:string}};
type AcceptedOffer={id:string;actorId:string;buyerId:string;initialActorId:string;listingOwnerId:string;listingType:string;sealedProductId:string|null;listingId:string;status:string;amount:number;items:string};

export async function GET(){
  const available=process.env.VIVREPLAY_MARKET_CHECKOUT_ENABLED==='true'&&process.env.VIVREPLAY_MARKET_SELLER_OPERATIONS_READY==='true'&&hasMarketXenithPaymentConfig()&&Boolean(process.env.BITESHIP_API_KEY?.trim());
  try{
    const profile=await user();
    const database=db();
    const voucherMonth=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit'}).format(new Date());
    const policies=await fetchMarketPolicies(database);
    let shippingVouchersRemaining=0;
    let shippingVoucherPeriod:'annual'|'monthly'|'none'='none';
    if(profile.tier==='pro'){
      const annualGrant=await database.prepare(`SELECT id,voucher_total AS voucherTotal,expires_at AS expiresAt FROM market_pro_voucher_grants WHERE owner_id=? AND starts_at<=CURRENT_TIMESTAMP AND expires_at>CURRENT_TIMESTAMP ORDER BY starts_at DESC LIMIT 1`).bind(profile.id).first<{id:string;voucherTotal:number;expiresAt:string}>().catch(()=>null);
      if(annualGrant){
        const usage=await database.prepare(`SELECT COUNT(*) AS total FROM checkout_orders WHERE buyer_id=? AND kind='MARKET' AND status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(details,'$.marketProShippingVoucherGrantId')=?`).bind(profile.id,annualGrant.id).first<{total:number}>();
        shippingVoucherPeriod='annual';shippingVouchersRemaining=Math.max(0,annualGrant.voucherTotal-(usage?.total??0));
      }else{
        const usage=await database.prepare(`SELECT COUNT(*) AS total FROM checkout_orders WHERE buyer_id=? AND kind='MARKET' AND status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(details,'$.marketProShippingVoucherMonth')=?`).bind(profile.id,voucherMonth).first<{total:number}>();
        shippingVoucherPeriod='monthly';shippingVouchersRemaining=Math.max(0,MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH-(usage?.total??0));
      }
    }
    let paymentChannels=[] as Awaited<ReturnType<typeof getXenithPaymentChannelChoices>>;
    let paymentChannelStatus:'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready'='not_configured';
    if(hasMarketXenithPaymentConfig()){
      let reportedChannels:Awaited<ReturnType<typeof getXenithPaymentChannels>>=[];
      try{reportedChannels=await getXenithPaymentChannels()}catch{paymentChannelStatus='provider_unavailable'}
      if(reportedChannels.length){try{paymentChannels=await getXenithPaymentChannelChoices(database);paymentChannelStatus=paymentChannels.some(channel=>channel.available!==false)?'ready':'all_disabled'}catch{paymentChannelStatus='settings_unavailable'}}
      else if(paymentChannelStatus!=='provider_unavailable')paymentChannelStatus='no_active_channels';
    }
    const serviceFeePercent=policies[profile.tier==='pro'?'pro':'free'].commissionPercent;
    return Response.json({available,sandbox:getXenithMode()==='sandbox',paymentChannels,paymentChannelStatus,buyerTier:profile.tier==='pro'?'pro':'free',buyerFeePercent:serviceFeePercent,serviceFeePercent,standardBuyerFeePercent:policies.free.commissionPercent,proBuyerFeePercent:policies.pro.commissionPercent,buyerFeeMinimum:policies.buyerFeeMinimum,buyerFeeCap:MARKET_BUYER_FEE_CAP,sellerFeePercent:serviceFeePercent,sellerFeeMinimum:policies.sellerFeeMinimum,shippingVoucherMinSubtotal:policies.shippingVoucherMinSubtotal,shippingVouchersRemaining,shippingVoucherPeriod},{headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie'}});
  }catch(error){return errorResponse(error)}
}

export async function POST(request:Request){
  try{
    guard(request);
    if(process.env.VIVREPLAY_MARKET_CHECKOUT_ENABLED!=='true'||process.env.VIVREPLAY_MARKET_SELLER_OPERATIONS_READY!=='true')throw new HttpError(503,'Market checkout is not available yet.');
    const profile=await user();
    const account=await getCurrentUser();
    if(!account?.email)throw new HttpError(401,'Sign in with an email address to continue.');
    const input=schema.parse(await request.json());
    const isIntl=input.shippingMode==='INTERNATIONAL_FLAT';
    if(!isIntl&&!hasMarketXenithPaymentConfig())throw new HttpError(503,'Payments are temporarily unavailable. Please try again later.');
    const paymentMethod=input.paymentMethod;
    const paymentChannel=normalizeXenithChannel(paymentMethod,input.paymentChannel);
    const availablePaymentChannels=isIntl?[]:await getEnabledXenithPaymentChannels(db(),{forceRefresh:true}).catch(()=>[]);
    const selectedPaymentChannel=isIntl?null:availablePaymentChannels.find(channel=>channel.method===paymentMethod&&channel.channel.toLowerCase()===paymentChannel.toLowerCase());
    if(!isIntl&&!selectedPaymentChannel)throw new HttpError(409,'That payment option is temporarily unavailable. Choose another method.');
    const database=db();
    await ensureListingGlobalSchema(database);
    const listing=await database.prepare(`SELECT l.id,l.seller_id AS sellerId,COALESCE(l.printing_id,l.sealed_product_id) AS printingId,l.sealed_product_id AS sealedProductId,l.instance_id AS instanceId,l.title,l.amount,l.currency,COALESCE(l.trade_scope,'ID_ONLY') AS tradeScope,l.intl_shipping_fee AS intlShippingFee,l.intl_shipping_note AS intlShippingNote,l.quantity,l.type,l.status,l.items,l.expires_at AS expiresAt,COALESCE(l.seller_covers_buyer_fee,0) AS sellerCoversBuyerFee,o.area_id AS originAreaId,o.postal_code AS originPostalCode,o.label AS originLabel FROM listings l LEFT JOIN seller_shipping_origins o ON o.owner_id=l.seller_id WHERE l.id=?`).bind(input.listingId).first<{id:string;sellerId:string;printingId:string;sealedProductId:string|null;instanceId:string|null;title:string;amount:number;currency:string;tradeScope:string;intlShippingFee:number|null;intlShippingNote:string|null;quantity:number;type:string;status:string;items:string|null;expiresAt:string|null;sellerCoversBuyerFee:number;originAreaId:string|null;originPostalCode:string|null;originLabel:string|null}>();
    if(!listing||listing.status!=='ACTIVE'||(listing.expiresAt&&new Date(`${listing.expiresAt.replace(' ','T')}Z`).getTime()<=Date.now()))throw new HttpError(404,'This listing is no longer available.');
    if(!isIntl&&listing.tradeScope==='GLOBAL_ONLY')throw new HttpError(400,'This listing uses international shipping only.');
    if(isIntl&&listing.tradeScope==='ID_ONLY')throw new HttpError(400,'This listing ships within Indonesia only.');
    if(!isIntl&&listing.currency!=='IDR')throw new HttpError(400,'Domestic Indonesia checkout uses IDR listings or USD Credits.');
    let acceptedOffer:AcceptedOffer|null=null;
    if(input.offerId){
      acceptedOffer=await database.prepare(`SELECT f.id,f.actor_id AS actorId,f.listing_id AS listingId,f.status,f.amount,f.items,l.type AS listingType,l.sealed_product_id AS sealedProductId,l.seller_id AS listingOwnerId,
        (SELECT first.actor_id FROM listing_offers first WHERE COALESCE(first.thread_id,first.id)=COALESCE(f.thread_id,f.id) ORDER BY first.created_at,first.rowid LIMIT 1) AS initialActorId,
        CASE WHEN l.type='WTB' THEN l.seller_id ELSE (SELECT first.actor_id FROM listing_offers first WHERE COALESCE(first.thread_id,first.id)=COALESCE(f.thread_id,f.id) ORDER BY first.created_at,first.rowid LIMIT 1) END AS buyerId
        FROM listing_offers f JOIN listings l ON l.id=f.listing_id WHERE f.id=?`).bind(input.offerId).first<AcceptedOffer>();
      if(!acceptedOffer||acceptedOffer.status!=='ACCEPTED'||acceptedOffer.buyerId!==profile.id||acceptedOffer.listingId!==listing.id||acceptedOffer.listingType!==listing.type||!['WTS','WTB'].includes(listing.type))throw new HttpError(409,'This accepted offer is no longer available for checkout.');
      const previousOrder=await database.prepare("SELECT id,status,expires_at AS expiresAt FROM checkout_orders WHERE offer_id=? ORDER BY created_at DESC LIMIT 1").bind(acceptedOffer.id).first<{id:string;status:string;expiresAt:string|null}>();
      if(previousOrder){
        const pendingPayment=previousOrder.status==='PENDING_PAYMENT'&&(!previousOrder.expiresAt||previousOrder.expiresAt>new Date().toISOString().replace('T',' ').slice(0,19));
        const completed=['PROCESSING','PAID','RECEIVED','FULFILLED'].includes(previousOrder.status);
        if(pendingPayment||completed)throw new HttpError(409,'Checkout has already started or completed for this accepted offer.');
      }
    }
    if(listing.type==='WTB'&&(!acceptedOffer||acceptedOffer.listingType!=='WTB'||!listing.sealedProductId))throw new HttpError(400,'A sealed buying request needs an accepted seller offer before checkout.');
    if((listing.type==='WTS'||listing.type==='WTA')&&listing.sellerId===profile.id)throw new HttpError(403,'You cannot purchase from your own listing.');
    if(listing.type==='WTA'){
      const firstPrinting=input.items[0]?.printingId??'';
      const auction=await database.prepare(`SELECT item_key AS itemKey,current_bid AS currentBid,highest_bidder_id AS highestBidderId,status,ends_at AS endsAt
        FROM market_auctions
        WHERE listing_id=? AND highest_bidder_id=? AND (status='ENDED' OR ends_at<=CURRENT_TIMESTAMP)
        ORDER BY CASE WHEN item_key=? THEN 0 WHEN item_key='__LOT__' THEN 1 ELSE 2 END
        LIMIT 1`).bind(listing.id,profile.id,firstPrinting).first<{itemKey:string;currentBid:number;highestBidderId:string|null;status:string;endsAt:string}>();
      if(!auction||auction.highestBidderId!==profile.id||(auction.status!=='ENDED'&&Date.parse(auction.endsAt)>Date.now())){
        throw new HttpError(403,'Only the winning bidder can check out after the auction ends.');
      }
      if(auction.currentBid>0)listing.amount=auction.currentBid;
    }
    const fulfillmentSellerId=listing.type==='WTB'?acceptedOffer!.initialActorId:listing.sellerId;

    const address=!isIntl?await database.prepare('SELECT recipient_name AS recipientName,phone,address_line AS addressLine,city,postal_code AS postalCode,area_id AS areaId,latitude,longitude,label FROM seller_shipping_origins WHERE owner_id=?').bind(profile.id).first<{recipientName:string|null;phone:string|null;addressLine:string;city:string;postalCode:string;areaId:string|null;latitude:number|null;longitude:number|null;label:string}>():null;
    if(address)address.phone=address.phone||profile.phone;
    if(address)address.recipientName=address.recipientName?.trim()||profile.display_name;
    if(!isIntl&&(!address?.addressLine||!address.city||!address.phone||(!/^\d{5}$/.test(address.postalCode)&&!isBiteshipAreaId(address.areaId))))throw new HttpError(400,'Save a delivery address, valid postal code or delivery area, and mobile number in your profile before checkout.');
    if(isIntl&&!input.intlRecipient)throw new HttpError(400,'Enter your international shipping address before checkout.');
    const seller=await database.prepare('SELECT area_id AS areaId,postal_code AS postalCode,label,recipient_name AS recipientName,phone,address_line AS addressLine,city,latitude,longitude FROM seller_shipping_origins WHERE owner_id=?').bind(fulfillmentSellerId).first<{areaId:string|null;postalCode:string;label:string|null;recipientName:string|null;phone:string|null;addressLine:string;city:string;latitude:number|null;longitude:number|null}>();
    if(!isIntl&&!seller)throw new HttpError(400,'The seller has not set a shipping address.');
    let sellerMethods:string[]=[];
    if(seller){try{const parsed=JSON.parse(seller.label??'{}');if(Array.isArray(parsed.methods))sellerMethods=parsed.methods.filter((item:unknown):item is string=>typeof item==='string')}catch{}}
    const couriers=enabledShippingCouriers(sellerMethods);
    if(!isIntl&&!couriers.length)throw new HttpError(400,'The seller has not enabled a delivery method.');

    const requestedLines=input.lines?.length?input.lines.map(line=>({listingId:line.listingId,items:line.items})): [{listingId:listing.id,items:input.items}];
    if(!input.lines?.length&&input.items.length>60)throw new HttpError(400,'Select up to 60 card entries.');
    if(input.offerId&&requestedLines.length!==1)throw new HttpError(400,'Accepted offers must be checked out on their listing.');
    if(requestedLines.length>10||new Set(requestedLines.map(line=>line.listingId)).size!==requestedLines.length)throw new HttpError(400,'Remove duplicate listings from the cart and try again.');
    const listingRows=await database.prepare(`SELECT l.id,l.seller_id AS sellerId,COALESCE(l.printing_id,l.sealed_product_id) AS printingId,l.instance_id AS instanceId,l.title,l.amount,l.currency,l.quantity,l.type,l.status,l.items,l.expires_at AS expiresAt,COALESCE(l.seller_covers_buyer_fee,0) AS sellerCoversBuyerFee FROM listings l WHERE l.id IN (${requestedLines.map(()=>'?').join(',')})`).bind(...requestedLines.map(line=>line.listingId)).all<{id:string;sellerId:string;printingId:string;instanceId:string|null;title:string;amount:number;currency:string;quantity:number;type:string;status:string;items:string|null;expiresAt:string|null;sellerCoversBuyerFee:number}>();
    const allListingsSellerCovered=listingRows.results.length>0&&listingRows.results.every(row=>Boolean(row.sellerCoversBuyerFee));
    const listingById=new Map(listingRows.results.map(row=>[row.id,row]));
    if(listingById.size!==requestedLines.length)throw new HttpError(404,'One or more listings are no longer available.');
    for(const row of listingRows.results){if(row.sellerId!==listing.sellerId)throw new HttpError(400,'A cart can only include listings from one seller.');const isWonAuction=row.type==='WTA'&&listing.id===row.id&&(row.status==='ACTIVE'||row.status==='ENDED'||row.status==='RESERVED');if(isWonAuction){row.amount=listing.amount;continue;}if(!(row.type==='WTS'||(acceptedOffer?.listingType==='WTB'&&row.type==='WTB'))||row.status!=='ACTIVE'||(row.expiresAt&&new Date(`${row.expiresAt.replace(' ','T')}Z`).getTime()<=Date.now()))throw new HttpError(409,'One or more listings are no longer available.');if(row.currency!==listing.currency)throw new HttpError(400,'Cart listings must use the same currency.');}
    const bundleByListing=new Map<string,BundleEntry[]>();
    for(const row of listingRows.results){let bundle:BundleEntry[];try{const parsed=row.items?JSON.parse(row.items) as BundleEntry[]:[];const valid=parsed.filter(item=>typeof item.printingId==='string'&&item.printingId&&Number.isInteger(item.quantity)&&item.quantity>0);const total=valid.reduce((sum,item)=>sum+item.quantity,0)||row.quantity;const fallback=Math.max(1,Math.floor(row.amount/Math.max(1,total)));bundle=valid.length?valid.map(item=>({...item,listingId:row.id,unitAmount:Number.isSafeInteger(item.unitAmount)&&item.unitAmount>0?item.unitAmount:fallback})):[{instanceId:row.instanceId??undefined,printingId:row.printingId,quantity:row.quantity,unitAmount:Math.max(1,Math.round(row.amount/row.quantity)),listingId:row.id}]}catch{bundle=[{instanceId:row.instanceId??undefined,printingId:row.printingId,quantity:row.quantity,unitAmount:Math.round(row.amount/row.quantity),listingId:row.id}]}bundleByListing.set(row.id,bundle);}
    const firstWanted=new Map<string,number>();for(const item of requestedLines[0].items)firstWanted.set(item.printingId,(firstWanted.get(item.printingId)??0)+item.quantity);
    let acceptedLines:BundleEntry[]=[];
    if(acceptedOffer){
      try{const parsed=JSON.parse(acceptedOffer.items) as BundleEntry[];acceptedLines=parsed.filter(item=>typeof item.printingId==='string'&&Number.isInteger(item.quantity)&&item.quantity>0&&Number.isSafeInteger(item.unitAmount)&&item.unitAmount>0)}catch{}
      const requested=[...firstWanted].sort(([a],[b])=>a.localeCompare(b));const offered=[...acceptedLines.reduce((map,item)=>map.set(item.printingId,(map.get(item.printingId)??0)+item.quantity),new Map<string,number>())].sort(([a],[b])=>a.localeCompare(b));
      if(JSON.stringify(requested)!==JSON.stringify(offered)||acceptedLines.reduce((sum,item)=>sum+item.quantity*item.unitAmount,0)!==acceptedOffer.amount)throw new HttpError(400,'Checkout cards and prices must match the accepted offer.');
    }
    const orderItems:BundleEntry[]=[];
    let subtotal=0;
    for(const line of requestedLines){
      const row=listingById.get(line.listingId)!;const bundle=bundleByListing.get(line.listingId)!;const wanted=new Map<string,number>();for(const item of line.items)wanted.set(item.printingId,(wanted.get(item.printingId)??0)+item.quantity);
      for(const [printingId,quantity] of wanted){
      const entries=bundle.filter(item=>item.printingId===printingId);
      const listed=entries.reduce((sum,item)=>sum+item.quantity,0);
      if(!listed||quantity>listed)throw new HttpError(400,'One or more selected cards are not in this listing.');
      let remaining=quantity;
      for(const entry of entries){
        if(remaining<=0)break;
        const reservedQuery=row.type==='WTB'?null:entry.instanceId
          ?database.prepare(`SELECT COALESCE(SUM(CAST(json_extract(j.value,'$.quantity') AS INTEGER)),0) AS quantity FROM checkout_orders o,json_each(o.items) j WHERE o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP)) AND json_extract(j.value,'$.instanceId')=?`).bind(entry.instanceId)
          :database.prepare(`SELECT COALESCE(SUM(CAST(json_extract(j.value,'$.quantity') AS INTEGER)),0) AS quantity FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP)) AND json_extract(j.value,'$.printingId')=?`).bind(row.id,row.id,printingId);
        const reserved=reservedQuery?await reservedQuery.first<{quantity:number}>():null;
        const held=reserved?.quantity??0;
        const available=Math.max(0,entry.quantity-held);
        const take=Math.min(available,remaining);
        if(take>0){if(entry.instanceId&&orderItems.some(item=>item.instanceId===entry.instanceId&&item.listingId!==row.id))throw new HttpError(409,'A card copy appears in more than one cart listing. Remove one listing and try again.');const unitAmount=Number.isSafeInteger(entry.unitAmount)&&entry.unitAmount>0?entry.unitAmount:Math.max(1,Math.round(row.amount/row.quantity));orderItems.push({...entry,listingId:row.id,quantity:take,unitAmount});subtotal+=take*unitAmount;remaining-=take;}
      }
      if(remaining>0)throw new HttpError(409,'Some selected cards are currently reserved by another checkout.');
    }
    }
    if(acceptedOffer){
      const priceQueues=new Map<string,Array<BundleEntry>>();
      for(const line of acceptedLines){const queue=priceQueues.get(line.printingId)??[];queue.push(line);priceQueues.set(line.printingId,queue)}
      const priced:BundleEntry[]=[];
      for(const entry of orderItems){let remaining=entry.quantity;const queue=priceQueues.get(entry.printingId)??[];while(remaining>0){const price=queue[0];if(!price)throw new HttpError(400,'Accepted offer prices no longer match the selected cards.');const take=Math.min(remaining,price.quantity);priced.push({...entry,...(acceptedOffer.listingType==='WTB'?price:{}),listingId:entry.listingId,quantity:take,unitAmount:price.unitAmount});remaining-=take;price.quantity-=take;if(!price.quantity)queue.shift()}}
      orderItems.splice(0,orderItems.length,...priced);subtotal=orderItems.reduce((sum,item)=>sum+item.quantity*item.unitAmount,0);
      if(subtotal!==acceptedOffer.amount)throw new HttpError(400,'The accepted offer total does not match its card prices.');
    }

    if(isIntl){
      if(!input.payWithCredits)throw new HttpError(400,'International checkout uses VivrePlay USD Credits. Top up USD Credits first.');
      const policies=await fetchMarketPolicies(database);
      const [buyerProfile,sellerProfile]=await Promise.all([
        database.prepare('SELECT tier FROM profiles WHERE id=?').bind(profile.id).first<{tier:string}>(),
        database.prepare('SELECT tier FROM profiles WHERE id=?').bind(fulfillmentSellerId).first<{tier:string}>(),
      ]);
      const buyerIsPro=buyerProfile?.tier==='pro';
      const buyerFeePercent=policies[buyerIsPro?'pro':'free'].commissionPercent;
      const sellerPolicy=policies[sellerProfile?.tier==='pro'?'pro':'free'];
      const rawIntlShipping=Math.max(0,Number(listing.intlShippingFee)||0);
      const toUsd=(val:number)=>listing.currency==='USD'?val:convertMoney(val,'IDR','USD');
      const subtotalUsd=toUsd(subtotal);
      const shippingUsd=toUsd(rawIntlShipping);
      const usdFeeCalc=calculateEffectiveBuyerFee({
        subtotal:subtotalUsd,
        baseBuyerFeePercent:policies.free.commissionPercent,
        proBuyerFeePercent:policies.pro.commissionPercent,
        buyerFeeMinimum:50,
        buyerIsPro,
        payWithCredits:true,
        sellerCoversBuyerFee:allListingsSellerCovered,
      });
      const buyerFeeUsd=usdFeeCalc.effectiveFee;
      const sellerCoveredBuyerUsd=usdFeeCalc.coveredFee;
      const sellerFeeUsd=Math.max(50,Math.round((subtotalUsd*sellerPolicy.commissionPercent)/100));
      const sellerNetUsd=Math.max(0,subtotalUsd-sellerFeeUsd-sellerCoveredBuyerUsd);
      const totalUsd=subtotalUsd+shippingUsd+buyerFeeUsd;
      const id=crypto.randomUUID();
      const intlRecipient=input.intlRecipient!;
      const intlDetails={
        shippingMode:'INTERNATIONAL_FLAT',
        recipientName:intlRecipient.recipientName,
        country:intlRecipient.country,
        addressLine:intlRecipient.addressLine,
        city:intlRecipient.city,
        postalCode:intlRecipient.postalCode,
        phone:intlRecipient.phone,
        courierName:'International Tracked',
        courierServiceName:listing.intlShippingNote||'Flat-rate International Shipping',
        courierCode:'intl_flat',
        courierServiceCode:'intl_flat',
        courierType:'parcel',
        marketBuyerFeePercent:buyerFeePercent,
        marketBuyerFeeAmount:buyerFeeUsd,
        buyerFeeWaiverReason:usdFeeCalc.waiverReason,
        sellerCoveredBuyerFee:sellerCoveredBuyerUsd,
        marketSellerFeePercent:sellerPolicy.commissionPercent,
        marketSellerFeeAmount:sellerFeeUsd,
        originalListingCurrency:listing.currency,
        originalListingSubtotal:subtotal,
        creditsUsedUsd:totalUsd,
      };
      const spend=await spendCredits(database,{
        profileId:profile.id,
        amount:totalUsd,
        currency:'USD',
        kind:'MARKET_ORDER',
        referenceId:id,
        description:`International order ${listing.title} ($${(totalUsd/100).toFixed(2)})`,
      });
      if(!spend.ok)throw new HttpError(402,'Insufficient USD Credits balance. Top up USD Credits first.');
      const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString().replace('T',' ').slice(0,19);
      const paymentId=`credits-usd:${id}`;
      await database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,seller_id,listing_id,offer_id,items,details,subtotal,seller_net_amount,shipping_fee,amount,currency,payment_id,status,expires_at)
        VALUES (?,'MARKET',?,?,?,?,?,?,?,?,?,?,'USD',?,'PENDING_PAYMENT',?)`).bind(
        id,
        profile.id,
        fulfillmentSellerId,
        listing.id,
        acceptedOffer?.id??null,
        JSON.stringify(orderItems),
        JSON.stringify(intlDetails),
        subtotalUsd,
        sellerNetUsd,
        shippingUsd,
        totalUsd,
        paymentId,
        expiresAt,
      ).run();
      await fulfillCheckoutOrder(database,{
        id,
        kind:'MARKET',
        buyerId:profile.id,
        sellerId:fulfillmentSellerId,
        listingId:listing.id,
        items:JSON.stringify(orderItems),
        details:JSON.stringify(intlDetails),
        subtotal:subtotalUsd,
        currency:'USD',
        paymentId,
      });
      return Response.json({id,checkoutUrl:`/checkout/order/${id}`,paidWithCredits:true,currency:'USD',amount:totalUsd},{status:201});
    }

    if(!seller||!address)throw new HttpError(400,'Shipping addresses are required.');
    if(!input.courierCode||!input.courierName||!input.courierServiceName||!input.courierServiceCode||!input.courierType)throw new HttpError(400,'Select a delivery courier service.');
    if(!couriers.includes(input.courierCode))throw new HttpError(409,'The seller no longer offers this courier. Choose another service.');
    const apiKey=process.env.BITESHIP_API_KEY;
    if(!apiKey)throw new HttpError(503,'Live shipping quotes are not configured yet.');
    const pickup=biteshipDestination(seller!.postalCode,seller!.areaId);
    const dropoff=biteshipDestination(address!.postalCode,isBiteshipAreaId(address!.areaId)?address!.areaId:null);
    if(!pickup.areaId&&!pickup.postalCode)throw new HttpError(400,'The seller needs a valid 5-digit pickup postal code.');
    if(!dropoff.areaId&&!dropoff.postalCode)throw new HttpError(400,'Save a valid 5-digit delivery postal code in your profile.');
    const quantity=orderItems.reduce((sum,item)=>sum+item.quantity,0);
    const parcel=marketParcel(orderItems);
    const hasProductItems=orderItems.some(item=>Boolean(item.sealedProductId||item.generalProduct));
    const hasCardItems=orderItems.some(item=>!item.sealedProductId&&!item.generalProduct);
    const parcelDescription=hasProductItems&&hasCardItems?'Market items':orderItems.some(item=>item.generalProduct)?'Market items':hasProductItems?'TCG products':'Trading cards';
    const packageItems=[{name:parcelDescription,value:subtotal,length:parcel.length,width:parcel.width,height:parcel.height,weight:Math.max(100,parcel.weight),quantity:1}];
    const {pricing:rates}=await shippingRateOptions(profile.id,listing.id,{couriers,origin:pickup,destination:dropoff,originLatitude:seller.latitude,originLongitude:seller.longitude,destinationLatitude:address.latitude,destinationLongitude:address.longitude,items:packageItems,courierInsurance:subtotal,refresh:true});
    const rate=rates.find(item=>item.courier_name===input.courierName&&item.courier_service_name===input.courierServiceName&&item.courier_code===input.courierCode&&item.courier_service_code===input.courierServiceCode);
    if(!rate||!Number.isSafeInteger(rate.price)||rate.price<0)throw new HttpError(409,'That delivery service is no longer available. Choose an updated quote.');

    const insuranceFee=Number.isSafeInteger(rate.insurance_fee)&&Number(rate.insurance_fee)>0?Number(rate.insurance_fee):0;
    const insuranceMandatory=rate.courier_code==='jntcargo'&&insuranceFee>0;
    if(input.shippingInsurance&&!insuranceFee&&!insuranceMandatory)throw new HttpError(409,'Insurance is no longer available for this delivery service. Choose another service or continue without it.');
    const baseShippingFee=Math.max(0,rate.price-insuranceFee);
    const shippingFee=insuranceMandatory?rate.price:baseShippingFee+(input.shippingInsurance?insuranceFee:0);
    if(input.shippingFee!==undefined&&input.shippingFee!==shippingFee)throw new HttpError(409,'The delivery fee changed. Refresh the shipping options before paying.');
    const id=crypto.randomUUID();
    const buyerProfile=await database.prepare('SELECT tier FROM profiles WHERE id=?').bind(profile.id).first<{tier:string}>();
    const buyerIsPro=buyerProfile?.tier==='pro';
    const policies=await fetchMarketPolicies(database);
    const buyerFeePercent=policies[buyerIsPro?'pro':'free'].commissionPercent;
    const feeCalc=calculateEffectiveBuyerFee({
      subtotal,
      baseBuyerFeePercent:policies.free.commissionPercent,
      proBuyerFeePercent:policies.pro.commissionPercent,
      buyerFeeMinimum:policies.buyerFeeMinimum,
      buyerIsPro,
      payWithCredits:Boolean(input.payWithCredits),
      applyCredits:Boolean(input.applyCredits),
      sellerCoversBuyerFee:allListingsSellerCovered,
    });
    const buyerServiceFeeAmount=feeCalc.effectiveFee;
    const voucherMonth=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit'}).format(new Date());
    const voucherEligible=buyerIsPro&&input.useShippingVoucher&&subtotal>=policies.shippingVoucherMinSubtotal&&rate.price>0;
    const annualGrant=buyerIsPro?await database.prepare(`SELECT id,voucher_total AS voucherTotal FROM market_pro_voucher_grants WHERE owner_id=? AND starts_at<=CURRENT_TIMESTAMP AND expires_at>CURRENT_TIMESTAMP ORDER BY starts_at DESC LIMIT 1`).bind(profile.id).first<{id:string;voucherTotal:number}>().catch(()=>null):null;
    const voucherUsage=voucherEligible?annualGrant
      ?await database.prepare(`SELECT COUNT(*) AS total FROM checkout_orders WHERE buyer_id=? AND kind='MARKET' AND status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(details,'$.marketProShippingVoucherGrantId')=?`).bind(profile.id,annualGrant.id).first<{total:number}>()
      :await database.prepare(`SELECT COUNT(*) AS total FROM checkout_orders WHERE buyer_id=? AND kind='MARKET' AND status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(details,'$.marketProShippingVoucherMonth')=?`).bind(profile.id,voucherMonth).first<{total:number}>():null;
    const voucherAvailable=voucherEligible&&(voucherUsage?.total??0)<(annualGrant?.voucherTotal??MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH);
    const shippingDiscount=voucherAvailable?Math.min(Math.round(baseShippingFee*MARKET_PRO_SHIPPING_VOUCHER_SHARE),MARKET_PRO_SHIPPING_VOUCHER_CAP):0;
    const sellerProfile=await database.prepare('SELECT tier FROM profiles WHERE id=?').bind(fulfillmentSellerId).first<{tier:string}>();
    const sellerPolicy=policies[sellerProfile?.tier==='pro'?'pro':'free'];
    const standardPolicy=policies.free;
    const sellerFeeAmount=calculateSellerServiceFee(subtotal,sellerPolicy.commissionPercent,policies.sellerFeeMinimum);
    const sellerCoveredBuyerFee=feeCalc.coveredFee;
    const sellerNetAmount=Math.max(0,subtotal-sellerFeeAmount-sellerCoveredBuyerFee);
    let appliedPromoCode:string|null=null;
    let promoDiscountAmount=0;
    if(input.promoCode?.trim()){
      const promoCheck=await previewCheckoutPromo(database,{profileId:profile.id,subtotal,buyerServiceFee:buyerServiceFeeAmount,sellerServiceFee:sellerFeeAmount,code:input.promoCode});
      if(!promoCheck.eligible)throw new HttpError(400,promoCheck.reason||'Promo code is not valid for this order.');
      appliedPromoCode=promoCheck.code;
      promoDiscountAmount=promoCheck.bonusAmount;
    }
    const amount=Math.max(0,subtotal+shippingFee-shippingDiscount+buyerServiceFeeAmount-promoDiscountAmount);
    const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString().replace('T',' ').slice(0,19);
    if(rate.type!==input.courierType)throw new HttpError(409,'That delivery service changed. Choose an updated quote.');
    const availableCollectionMethods=Array.isArray(rate.available_collection_method)?rate.available_collection_method.filter((method):method is string=>method==='pickup'||method==='drop_off'):[];
    const shipping={recipientName:address.recipientName,addressLine:address.addressLine,city:address.city,postalCode:address.postalCode,areaId:dropoff.areaId,latitude:address.latitude,longitude:address.longitude,phone:address.phone,courierName:rate.courier_name,courierServiceName:rate.courier_service_name,courierCode:rate.courier_code,courierServiceCode:rate.courier_service_code,courierCompany:rate.company,courierType:rate.type,availableCollectionMethods:availableCollectionMethods.length?availableCollectionMethods:['pickup'],insurance:insuranceFee&&(input.shippingInsurance||insuranceMandatory)?{value:subtotal,fee:insuranceFee}:null,sender:{recipientName:seller.recipientName,addressLine:seller.addressLine,city:seller.city,postalCode:seller.postalCode,areaId:pickup.areaId,latitude:seller.latitude,longitude:seller.longitude,phone:seller.phone},shippingLabel:address.label,marketFeePercent:sellerPolicy.commissionPercent,marketSellerFeeMinimum:policies.sellerFeeMinimum,marketSellerFeeAmount:sellerFeeAmount,marketSellerTier:sellerProfile?.tier==='pro'?'pro':'free',marketStandardFeePercent:standardPolicy.commissionPercent,marketBuyerFeePercent:buyerFeePercent,marketBuyerFeeAmount:buyerServiceFeeAmount,marketBuyerFeeCap:getMarketBuyerFeeCap(subtotal),marketBuyerTier:buyerIsPro?'pro':'free',buyerFeeWaiverReason:feeCalc.waiverReason,sellerCoveredBuyerFee,marketProShippingDiscount:shippingDiscount,marketProShippingVoucherMonth:voucherAvailable&&!annualGrant?voucherMonth:null,marketProShippingVoucherGrantId:voucherAvailable?annualGrant?.id??null:null};
    const requested=new Map<string,{listingId:string;instanceId:string|null;printingId:string;quantity:number;capacity:number}>();
    for(const item of orderItems){const sourceListingId=item.listingId||listing.id;const key=`${sourceListingId}:${item.instanceId?`instance:${item.instanceId}`:`printing:${item.printingId}`}`;const entry=requested.get(key)??{listingId:sourceListingId,instanceId:item.instanceId??null,printingId:item.printingId,quantity:0,capacity:0};entry.quantity+=item.quantity;requested.set(key,entry);}
    for(const [sourceListingId,bundle] of bundleByListing){for(const item of bundle){const key=`${sourceListingId}:${item.instanceId?`instance:${item.instanceId}`:`printing:${item.printingId}`}`;const requestedEntry=requested.get(key);if(requestedEntry)requestedEntry.capacity+=item.quantity;}}
    const reservationChecks=acceptedOffer?.listingType==='WTB'?'1=1':`NOT EXISTS(SELECT 1 FROM json_each(?) requested WHERE CAST(json_extract(requested.value,'$.quantity') AS INTEGER)+COALESCE((SELECT SUM(CAST(json_extract(j.value,'$.quantity') AS INTEGER)) FROM checkout_orders o,json_each(o.items) j WHERE ((json_extract(requested.value,'$.instanceId') IS NOT NULL AND json_extract(j.value,'$.instanceId')=json_extract(requested.value,'$.instanceId')) OR (json_extract(requested.value,'$.instanceId') IS NULL AND (json_extract(j.value,'$.listingId')=json_extract(requested.value,'$.listingId') OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=json_extract(requested.value,'$.listingId'))))) AND o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP)) AND ((json_extract(requested.value,'$.instanceId') IS NOT NULL AND json_extract(j.value,'$.instanceId')=json_extract(requested.value,'$.instanceId')) OR (json_extract(requested.value,'$.instanceId') IS NULL AND json_extract(j.value,'$.instanceId') IS NULL AND json_extract(j.value,'$.printingId')=json_extract(requested.value,'$.printingId')))),0)>CAST(json_extract(requested.value,'$.capacity') AS INTEGER))`;
    const listingGuards=listingRows.results.map(()=>`AND EXISTS(SELECT 1 FROM listings current WHERE current.id=? AND current.seller_id=? AND (current.status='ACTIVE' OR (current.type='WTA' AND current.status IN ('RESERVED','ENDED'))) AND current.amount=? AND current.quantity=? AND current.items IS ? AND (current.expires_at IS NULL OR current.expires_at>CURRENT_TIMESTAMP))`).join('\n');
    const listingGuardBindings=listingRows.results.flatMap(row=>[row.id,row.sellerId,row.amount,row.quantity,row.items]);
    const offerGuard=acceptedOffer
      ?`AND EXISTS(SELECT 1 FROM listing_offers f WHERE f.id=? AND f.listing_id=? AND f.status='ACCEPTED' AND (SELECT first.actor_id FROM listing_offers first WHERE COALESCE(first.thread_id,first.id)=COALESCE(f.thread_id,f.id) ORDER BY first.created_at,first.rowid LIMIT 1)=?) AND NOT EXISTS(SELECT 1 FROM checkout_orders prior WHERE prior.offer_id=? AND (prior.status IN ('PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED','FULFILLED') OR (prior.status='PENDING_PAYMENT' AND prior.expires_at>CURRENT_TIMESTAMP)))`
      :'';
    const offerBindings=acceptedOffer?[acceptedOffer.id,listing.id,acceptedOffer.initialActorId,acceptedOffer.id]:[];
    const orderDetails={...shipping,parcel,parcelDescription,promoCode:appliedPromoCode,promoDiscountAmount,ipaymuSelectedMethod:paymentMethod,ipaymuSelectedChannel:paymentChannel,ipaymuSelectedName:selectedPaymentChannel?.name??'QRIS',ipaymuSelectedLogo:selectedPaymentChannel?.logo??''};
    const inserted=await database.prepare(`INSERT INTO checkout_orders (id,kind,buyer_id,seller_id,listing_id,offer_id,items,details,subtotal,seller_net_amount,shipping_fee,amount,currency,status,expires_at)
      SELECT ?,'MARKET',?,?,?,?,?,?,?,?,?,?,?,'PENDING_PAYMENT',?
      WHERE EXISTS(SELECT 1 FROM listings current WHERE current.id=? AND (current.status='ACTIVE' OR (current.type='WTA' AND current.status IN ('RESERVED','ENDED'))) AND current.amount=? AND current.quantity=? AND current.items IS ? AND (current.expires_at IS NULL OR current.expires_at>CURRENT_TIMESTAMP))
      ${listingGuards}
      ${offerGuard}
      AND ${reservationChecks}
      AND (?=0 OR ((? IS NOT NULL AND EXISTS(SELECT 1 FROM market_pro_voucher_grants g WHERE g.id=? AND g.owner_id=? AND g.starts_at<=CURRENT_TIMESTAMP AND g.expires_at>CURRENT_TIMESTAMP) AND (SELECT COUNT(*) FROM checkout_orders prior WHERE prior.buyer_id=? AND prior.kind='MARKET' AND prior.status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(prior.details,'$.marketProShippingVoucherGrantId')=?)<${MARKET_PRO_SHIPPING_VOUCHERS_PER_YEAR}) OR (? IS NULL AND (SELECT COUNT(*) FROM checkout_orders prior WHERE prior.buyer_id=? AND prior.kind='MARKET' AND prior.status IN ('PENDING_PAYMENT','PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED') AND json_extract(prior.details,'$.marketProShippingVoucherMonth')=?)<${MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH})))`)
      .bind(id,profile.id,fulfillmentSellerId,listing.id,acceptedOffer?.id??null,JSON.stringify(orderItems),JSON.stringify(orderDetails),subtotal,sellerNetAmount,shippingFee,amount,'IDR',expiresAt,listing.id,listing.amount,listing.quantity,listing.items,...listingGuardBindings,...offerBindings,...(reservationChecks==='1=1'?[]:[JSON.stringify([...requested.values()])]),voucherAvailable?1:0,annualGrant?.id??null,annualGrant?.id??null,profile.id,profile.id,annualGrant?.id??null,annualGrant?.id??null,profile.id,voucherMonth).run();
    if(!inserted.meta.changes)throw new HttpError(409,voucherAvailable?'Your monthly shipping benefit was just used. Refresh checkout to continue.':'This listing changed or the selected cards were reserved by another checkout. Refresh and try again.');
    let payableAmount=amount;
    let creditsApplied=0;
    if(input.payWithCredits||input.applyCredits){
      const wallet=await getCreditWallet(database,profile.id);
      const toApply=input.payWithCredits?amount:Math.min(wallet.balance,amount);
      if(input.payWithCredits&&wallet.balance<amount){
        await database.prepare("DELETE FROM checkout_orders WHERE id=? AND status='PENDING_PAYMENT'").bind(id).run();
        throw new HttpError(402,'Insufficient VivrePlay Credits balance.');
      }
      if(toApply>0){
        const spend=await spendCredits(database,{
          profileId:profile.id,
          amount:toApply,
          kind:'MARKET_ORDER',
          referenceId:id,
          description:toApply>=amount?`Market order ${listing.title}`:`Partial credits for ${listing.title}`,
        });
        if(!spend.ok){
          await database.prepare("DELETE FROM checkout_orders WHERE id=? AND status='PENDING_PAYMENT'").bind(id).run();
          throw new HttpError(402,'Insufficient VivrePlay Credits balance.');
        }
        creditsApplied=toApply;
        payableAmount=Math.max(0,amount-toApply);
        if(payableAmount===0){
          const creditPaymentId=`CREDITS:${id}`;
          await database.prepare("UPDATE checkout_orders SET amount=0,payment_id=?,details=json_set(details,'$.paidWithCredits',1,'$.creditsApplied',?) WHERE id=? AND status='PENDING_PAYMENT'").bind(creditPaymentId,creditsApplied,id).run();
          await fulfillCheckoutOrder(database,{
            id,
            kind:'MARKET',
            buyerId:profile.id,
            sellerId:fulfillmentSellerId,
            listingId:listing.id,
            items:JSON.stringify(orderItems),
            details:JSON.stringify({...orderDetails,paidWithCredits:true,creditsApplied}),
            subtotal,
            paymentId:creditPaymentId,
          });
          await syncSocialListingStage({listingIds:listingRows.results.map(row=>row.id),stage:'SOLD'}).catch(()=>{});
          return Response.json({id,paidWithCredits:true,creditsApplied,balance:spend.balance,checkoutUrl:`/checkout/order/${id}`,subtotal,shippingFee,shippingDiscount,buyerServiceFeeAmount,total:0},{status:201});
        }
        await database.prepare("UPDATE checkout_orders SET amount=?,details=json_set(details,'$.creditsApplied',?,'$.originalAmount',?) WHERE id=? AND status='PENDING_PAYMENT'").bind(payableAmount,creditsApplied,amount,id).run();
      }
    }
    await syncSocialListingStage({listingIds:listingRows.results.map(row=>row.id),stage:'BOOKED'}).catch(()=>{});
    return Response.json({id,checkoutUrl:`/checkout/order/${id}`,creditsApplied,subtotal,shippingFee,shippingDiscount,buyerServiceFeeAmount,total:payableAmount},{status:201});
  }catch(error){return errorResponse(error)}
}
