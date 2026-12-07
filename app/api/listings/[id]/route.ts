import {after} from 'next/server';
import {notifyListingWatchers} from '@/lib/server/market-watch-alerts';
import {user,db,errorResponse,guard,HttpError} from '@/lib/server/store';
import {getDynamicListingPolicy,computeListingExpiration,MARKET_FREE_AUCTION_SCHEDULE_DAYS,MARKET_PRO_ANNUAL_AUCTION_SCHEDULE_DAYS,MARKET_PRO_MONTHLY_AUCTION_SCHEDULE_DAYS} from '@/lib/market/policy';
import {z} from 'zod';
import {MARKET_MAX_COPIES_PER_CARD,MARKET_ABSOLUTE_MAX_LISTING_COPIES} from '@/lib/market/listing-limits';
import {enforceMarketListingLimits} from '@/lib/server/market-listing-limits';
import {computeInitialAuctionEndsAtMs,validateFixedAuctionEndsAt,validateScheduledStartAt} from '@/lib/market/auction';
import {DEFAULT_AUCTION_ITEM_KEY,ensureAuctionSchema,getAuctionRoomStub} from '@/lib/server/auctions';

const addItemsSchema=z.object({action:z.literal('add-items'),items:z.array(z.object({instanceId:z.string().uuid(),printingId:z.string().min(1),quantity:z.number().int().min(1).max(MARKET_MAX_COPIES_PER_CARD),unitAmount:z.number().int().min(1).max(100000000000)})).min(1).max(MARKET_ABSOLUTE_MAX_LISTING_COPIES)});
const removeItemSchema=z.object({action:z.literal('remove-item'),itemIndex:z.number().int().min(0).max(MARKET_ABSOLUTE_MAX_LISTING_COPIES-1)});

function labelStyleFromSubgrades(value:string|Record<string,unknown>|null|undefined):'clear'|'standard'{
  try{
    const subgrades=typeof value==='string'?JSON.parse(value) as Record<string,unknown>:value;
    return String(subgrades?.__labelStyle??'').toLowerCase()==='clear'?'clear':'standard';
  }catch{return 'standard'}
}

export async function DELETE(req:Request,{params}:{params:Promise<{id:string}>}){
  try{
    guard(req);
    const p=await user();
    const {id}=await params;

    const d=db();
    await ensureAuctionSchema(d);
    const activeBid=await d.prepare("SELECT 1 AS found FROM market_auctions WHERE listing_id=? AND status='ACTIVE' AND bid_count>0 LIMIT 1").bind(id).first<{found:number}>().catch(()=>null);
    if(activeBid){
      throw new HttpError(409,'An active auction with bids cannot be closed until it finishes.');
    }

    const result=await d.prepare(
      "UPDATE listings SET status='CLOSED' WHERE id=? AND seller_id=? AND status!='SOLD'"
    ).bind(id,p.id).run();

    if(!result.meta.changes){
      throw new HttpError(404,'Listing not found, already sold, or you do not have permission to close it.');
    }

    return Response.json({ok:true,id,status:'CLOSED'});
  }catch(e){
    return errorResponse(e);
  }
}

export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){
  try{
    guard(req);
    const p=await user();
    const {id}=await params;
    const body=await req.json() as {action?:unknown;amount?:unknown;prices?:unknown;title?:unknown;negotiable?:unknown;sellerCoversBuyerFee?:unknown};
    if(body.action==='reorder-items'){
      const input=z.object({action:z.literal('reorder-items'),order:z.array(z.number().int().min(0).max(MARKET_ABSOLUTE_MAX_LISTING_COPIES-1)).min(2).max(MARKET_ABSOLUTE_MAX_LISTING_COPIES)}).parse(body);
      const d=db();
      const listing=await d.prepare("SELECT items FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{items:string|null}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      let entries:Array<Record<string,unknown>>=[];
      try{const parsed=JSON.parse(listing.items||'[]') as unknown;if(Array.isArray(parsed))entries=parsed as Array<Record<string,unknown>>}catch{}
      if(entries.length!==input.order.length||new Set(input.order).size!==entries.length||input.order.some(index=>index>=entries.length))throw new HttpError(409,'The listing cards changed. Refresh and try again.');
      const openCheckout=await d.prepare(`SELECT 1 AS found FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP) LIMIT 1`).bind(id,id).first<{found:number}>();
      if(openCheckout)throw new HttpError(409,'Cards cannot be reordered while a buyer is checking out. Try again after checkout closes.');
      const reordered=JSON.stringify(input.order.map(index=>entries[index]));
      const changed=await d.prepare(`UPDATE listings SET items=? WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED') AND (items=? OR (items IS NULL AND ? IS NULL))
        AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))`).bind(reordered,id,p.id,listing.items,listing.items,id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'The listing changed. Refresh and try again.');
      after(()=>notifyListingWatchers(id));
      return Response.json({ok:true,id});
    }
    if(body.action==='remove-item'){
      const input=removeItemSchema.parse(body);
      const d=db();
      const listing=await d.prepare("SELECT items,quantity,amount FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{items:string|null;quantity:number;amount:number}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      const openCheckout=await d.prepare(`SELECT 1 AS found FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP) LIMIT 1`).bind(id,id).first<{found:number}>();
      if(openCheckout)throw new HttpError(409,'This listing is in a buyer’s checkout. Try again after checkout closes.');
      let entries:Array<Record<string,unknown>>=[];
      try{const parsed=JSON.parse(listing.items??'[]') as unknown;if(Array.isArray(parsed))entries=parsed.filter((entry):entry is Record<string,unknown>=>Boolean(entry&&typeof entry==='object'&&typeof (entry as {printingId?:unknown}).printingId==='string'&&Number.isInteger((entry as {quantity?:unknown}).quantity)&&Number((entry as {quantity?:unknown}).quantity)>0));}catch{}
      if(!entries.length||input.itemIndex>=entries.length)throw new HttpError(409,'The listing items changed. Refresh and try again.');
      const remaining=entries.filter((_,index)=>index!==input.itemIndex);
      if(!remaining.length)throw new HttpError(400,'Close the listing to remove its last item.');
      const quantity=remaining.reduce((sum,entry)=>sum+Number(entry.quantity),0);
      const fallbackUnitAmount=Math.max(1,Math.round(listing.amount/Math.max(1,listing.quantity)));
      const amount=remaining.reduce((sum,entry)=>sum+Number(entry.quantity)*(Number.isSafeInteger(entry.unitAmount)&&Number(entry.unitAmount)>0?Number(entry.unitAmount):fallbackUnitAmount),0);
      if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(amount)||amount<0||amount>100000000000)throw new HttpError(409,'The remaining listing total could not be updated. Refresh and try again.');
      const items=JSON.stringify(remaining);
      const changed=await d.prepare(`UPDATE listings SET items=?,quantity=?,amount=?
        WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED') AND quantity=? AND amount=? AND (items=? OR (items IS NULL AND ? IS NULL))
        AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))`).bind(items,quantity,amount,id,p.id,listing.quantity,listing.amount,listing.items,listing.items,id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'The listing changed. Refresh and try again.');
      after(()=>notifyListingWatchers(id,amount<listing.amount));
      return Response.json({ok:true,id,quantity,amount});
    }
    if(body.action==='add-items'){
      const input=addItemsSchema.parse(body);
      const d=db();
      const listing=await d.prepare("SELECT id,instance_id AS instanceId,printing_id AS printingId,amount,quantity,condition,items,status FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{id:string;instanceId:string|null;printingId:string;amount:number;quantity:number;condition:string;items:string|null;status:string}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      const openCheckout=await d.prepare(`SELECT 1 AS found FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP) LIMIT 1`).bind(id,id).first<{found:number}>();
      if(openCheckout)throw new HttpError(409,'Cards cannot be added while a buyer is checking out. Try again after that checkout closes.');
      type ListingEntry={instanceId?:string;printingId:string;quantity:number;condition?:string;unitAmount:number;productType?:'RAW'|'GRADED';gradingCompany?:string;grade?:string;certification?:string;slabLabelStyle?:'clear'|'standard'};
      let entries:ListingEntry[] = [];
      try{const parsed=listing.items?JSON.parse(listing.items) as unknown:[];if(Array.isArray(parsed))entries=parsed.filter((entry):entry is ListingEntry=>Boolean(entry&&typeof entry==='object'&&typeof entry.printingId==='string'&&Number.isInteger(entry.quantity)&&entry.quantity>0));}catch{}
      if(!entries.length)entries=[{instanceId:listing.instanceId??undefined,printingId:listing.printingId,quantity:listing.quantity,condition:listing.condition,unitAmount:Math.max(1,Math.round(listing.amount/listing.quantity))}];
      const addedByInstance=new Map<string,{printingId:string;quantity:number;condition:string;type:'RAW'|'GRADED';unitAmount:number;gradingCompany?:string;grade?:string;certification?:string;slabLabelStyle?:'clear'|'standard'}>();
      for(const item of input.items){
        const owned=await d.prepare("SELECT c.printing_id AS printingId,c.quantity,c.condition,c.type,gp.short_name AS gradingCompany,g.grade,g.certification,g.subgrades FROM collectible_instances c LEFT JOIN graded_cards g ON g.instance_id=c.id LEFT JOIN grading_providers gp ON gp.id=g.provider_id WHERE c.id=? AND c.owner_id=? AND c.deleted_at IS NULL").bind(item.instanceId,p.id).first<{printingId:string;quantity:number;condition:string;type:string;gradingCompany:string|null;grade:string|null;certification:string|null;subgrades:string|Record<string,unknown>|null}>();
        if(!owned||!['RAW','GRADED'].includes(owned.type)||owned.printingId!==item.printingId)throw new HttpError(400,'Choose an available card from your Vault.');
        if(owned.type==='GRADED'&&(item.quantity!==1||!owned.gradingCompany||!owned.grade))throw new HttpError(400,'A graded slab can only be listed as one copy and must have its grading details.');
        const matching=owned.type==='RAW'?entries.find(entry=>entry.printingId===item.printingId&&entry.condition===owned.condition&&entry.productType!=='GRADED'):undefined;
        const unitAmount=matching?.unitAmount??item.unitAmount;
        const prior=addedByInstance.get(item.instanceId);
        if(owned.type==='GRADED'&&(prior||item.quantity!==1))throw new HttpError(400,'A graded slab can only be added once.');
        addedByInstance.set(item.instanceId,{printingId:item.printingId,quantity:(prior?.quantity??0)+item.quantity,condition:owned.condition,type:owned.type as 'RAW'|'GRADED',unitAmount,gradingCompany:owned.gradingCompany??undefined,grade:owned.grade??undefined,certification:owned.certification??undefined,slabLabelStyle:owned.type==='GRADED'?labelStyleFromSubgrades(owned.subgrades):undefined});
      }
      for(const [instanceId,addition] of addedByInstance){
        const existing=entries.find(entry=>entry.instanceId===instanceId);
        if(existing){
          if(addition.type!=='RAW'||existing.printingId!==addition.printingId||existing.condition!==addition.condition)throw new HttpError(400,'This Vault item does not match the listing entry.');
          existing.quantity+=addition.quantity;
        }else entries.push(addition.type==='GRADED'
          ? {instanceId,printingId:addition.printingId,quantity:addition.quantity,unitAmount:addition.unitAmount,productType:'GRADED',gradingCompany:addition.gradingCompany,grade:addition.grade,certification:addition.certification,slabLabelStyle:addition.slabLabelStyle}
          : {instanceId,printingId:addition.printingId,quantity:addition.quantity,condition:addition.condition,unitAmount:addition.unitAmount,productType:'RAW'});
      }
      const policy=await getDynamicListingPolicy(p.tier,d,p.pro_billing_period);
      await enforceMarketListingLimits(d,entries,policy);
      const quantity=entries.reduce((sum,entry)=>sum+entry.quantity,0);
      const amount=entries.reduce((sum,entry)=>sum+entry.quantity*entry.unitAmount,0);
      if(quantity>policy.maxListingCopies)throw new HttpError(400,`A listing can include up to ${policy.maxListingCopies} cards.`);
      if(!Number.isSafeInteger(amount)||amount<1||amount>100000000000)throw new HttpError(400,'The listing total is over the price limit.');
      const itemsJson=JSON.stringify(entries);
      const changed=await d.prepare(`UPDATE listings SET items=?,quantity=?,amount=?
        WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED') AND quantity=? AND amount=? AND (items=? OR (items IS NULL AND ? IS NULL))
          AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))
          AND NOT EXISTS(
            SELECT 1 FROM (SELECT json_extract(value,'$.instanceId') AS instanceId,SUM(CAST(json_extract(value,'$.quantity') AS INTEGER)) AS quantity FROM json_each(?) GROUP BY json_extract(value,'$.instanceId')) requested
            LEFT JOIN collectible_instances owned ON owned.id=requested.instanceId AND owned.owner_id=? AND owned.deleted_at IS NULL
            WHERE owned.id IS NULL OR requested.quantity > owned.quantity
              - COALESCE((SELECT SUM(CASE WHEN l.items IS NULL THEN l.quantity ELSE 0 END) FROM listings l WHERE l.seller_id=? AND l.instance_id=requested.instanceId AND l.id<>? AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)
              - COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER)) FROM listings l,json_each(l.items) entry WHERE l.seller_id=? AND json_extract(entry.value,'$.instanceId')=requested.instanceId AND l.id<>? AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)
              - COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER)) FROM checkout_orders o,json_each(o.items) entry WHERE json_extract(entry.value,'$.instanceId')=requested.instanceId AND o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP))),0)
          )`).bind(itemsJson,quantity,amount,id,p.id,listing.quantity,listing.amount,listing.items,listing.items,id,id,itemsJson,p.id,p.id,id,p.id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'The listing or available Vault quantity changed. Refresh and try again.');
      after(()=>notifyListingWatchers(id));
      return Response.json({ok:true,id,amount,quantity,items:entries});
    }
    if(body.action==='terms'){
      if(typeof body.negotiable!=='boolean')throw new HttpError(400,'Choose valid price terms.');
      const d=db();
      const listing=await d.prepare("SELECT negotiable FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{negotiable:number}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      const changed=await d.prepare(`UPDATE listings SET negotiable=? WHERE id=? AND seller_id=? AND type='WTS' AND negotiable=? AND status IN ('ACTIVE','PAUSED')
        AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))`).bind(Number(body.negotiable),id,p.id,listing.negotiable,id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'An active checkout is using this listing. Try again after it closes.');
      return Response.json({ok:true,id,negotiable:body.negotiable});
    }
    if(body.action==='buyer-fee-cover'){
      if(typeof body.sellerCoversBuyerFee!=='boolean')throw new HttpError(400,'Choose a valid buyer fee option.');
      const d=db();
      const listing=await d.prepare("SELECT COALESCE(seller_covers_buyer_fee,0) AS sellerCoversBuyerFee FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{sellerCoversBuyerFee:number}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      const changed=await d.prepare(`UPDATE listings SET seller_covers_buyer_fee=? WHERE id=? AND seller_id=? AND type='WTS' AND COALESCE(seller_covers_buyer_fee,0)=? AND status IN ('ACTIVE','PAUSED')
        AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))`).bind(Number(body.sellerCoversBuyerFee),id,p.id,listing.sellerCoversBuyerFee,id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'An active checkout is using this listing. Try again after it closes.');
      return Response.json({ok:true,id,sellerCoversBuyerFee:body.sellerCoversBuyerFee});
    }
    if(body.action==='details'){
      const d=db();
      const listing=await d.prepare("SELECT id,title,amount,quantity,type,status,items,negotiable FROM listings WHERE id=? AND seller_id=? AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{id:string;title:string;amount:number;quantity:number;type:string;status:string;items:string|null;negotiable:number}>();
      if(!listing)throw new HttpError(404,'Listing not found or unavailable to edit.');
      if(typeof body.title!=='string')throw new HttpError(400,'Enter a listing title.');
      const title=body.title.trim();
      if(title.length<3||title.length>100)throw new HttpError(400,'Title must be 3–100 characters.');
      if(body.negotiable!==undefined&&typeof body.negotiable!=='boolean')throw new HttpError(400,'Choose valid price terms.');
      let entries:Array<Record<string,unknown>>=[];
      try{const parsed=JSON.parse(listing.items||'[]') as unknown;if(Array.isArray(parsed))entries=parsed as Array<Record<string,unknown>>}catch{}
      const prices=body.prices;
      let amount=listing.amount;
      let items=listing.items;
      if(prices!==undefined){
        if(!Array.isArray(prices)||prices.some(value=>!Number.isSafeInteger(value)||Number(value)<1||Number(value)>100000000000))throw new HttpError(400,'Enter a valid unit price for every card.');
        if(entries.length){
          if(prices.length!==entries.length)throw new HttpError(400,'Enter a valid unit price for every card.');
          amount=entries.reduce((sum,entry,index)=>sum+Number(entry.quantity)*Number(prices[index]),0);
          items=JSON.stringify(entries.map((entry,index)=>({...entry,unitAmount:prices[index]})));
        }else{
          if(prices.length!==1)throw new HttpError(400,'Enter a valid price for this listing.');
          amount=Number(prices[0])*listing.quantity;
        }
      }
      if(!Number.isSafeInteger(amount)||amount<1||amount>100000000000)throw new HttpError(400,'The listing price is too large.');
      const negotiable=listing.type==='WTS'?(body.negotiable===undefined?listing.negotiable:Number(body.negotiable)):listing.negotiable;
      const changed=await d.prepare(`UPDATE listings SET title=?,amount=?,items=?,negotiable=?
        WHERE id=? AND seller_id=? AND title=? AND amount=? AND negotiable=? AND status IN ('ACTIVE','PAUSED')
        AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j
          WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?))
          AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))`).bind(title,amount,items,negotiable,id,p.id,listing.title,listing.amount,listing.negotiable,id,id).run();
      if(!changed.meta.changes)throw new HttpError(409,'An active checkout is using this listing. Try again after it closes.');
      if(amount!==listing.amount)after(()=>notifyListingWatchers(id,amount<listing.amount));
      return Response.json({ok:true,id,title,amount,negotiable:Boolean(negotiable),prices:Array.isArray(prices)?prices:[]});
    }
    if(body.action==='price'){
      const d=db();const listing=await d.prepare("SELECT amount,quantity,items FROM listings WHERE id=? AND seller_id=? AND type='WTS' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{amount:number;quantity:number;items:string|null}>();if(!listing)throw new HttpError(404,'Listing not found.');
      let entries:Array<Record<string,unknown>>=[];try{entries=JSON.parse(listing.items||'[]')}catch{};
      let amount:number;let items:string|null=listing.items;
      if(Array.isArray(body.prices)&&entries.length){const prices=body.prices;if(prices.length!==entries.length||prices.some(v=>!Number.isSafeInteger(v)||Number(v)<1||Number(v)>100000000000))throw new HttpError(400,'Enter a valid unit price for every card.');amount=entries.reduce((sum,e,i)=>sum+Number(e.quantity)*Number(prices[i]),0);items=JSON.stringify(entries.map((e,i)=>({...e,unitAmount:prices[i]})));}
      else{if(entries.length>1)throw new HttpError(400,'Set a unit price for every card.');if(!Number.isSafeInteger(body.amount)||Number(body.amount)<1)throw new HttpError(400,'Enter a valid listing price.');amount=Number(body.amount);if(amount%listing.quantity!==0)throw new HttpError(400,'The total must divide evenly across card copies.');if(entries.length)items=JSON.stringify(entries.map(e=>({...e,unitAmount:amount/listing.quantity})));}
      if(!Number.isSafeInteger(amount)||amount>100000000000)throw new HttpError(400,'The listing price is too large.');
      const changed=await d.prepare("UPDATE listings SET amount=?,items=? WHERE id=? AND seller_id=? AND amount=? AND type='WTS' AND status IN ('ACTIVE','PAUSED') AND NOT EXISTS(SELECT 1 FROM checkout_orders o,json_each(o.items) j WHERE (json_extract(j.value,'$.listingId')=? OR (json_extract(j.value,'$.listingId') IS NULL AND o.listing_id=?)) AND o.status IN ('PENDING_PAYMENT','PROCESSING') AND (o.expires_at IS NULL OR o.expires_at>CURRENT_TIMESTAMP))").bind(amount,items,id,p.id,listing.amount,id,id).run();if(!changed.meta.changes)throw new HttpError(409,'The listing changed or an active checkout reserves its price. Refresh and try again.');
      after(()=>notifyListingWatchers(id,amount<listing.amount));return Response.json({ok:true,amount});
    }
    if(body.action==='auction-settings'){
      const d=db();
      const input=z.object({
        action:z.literal('auction-settings'),
        itemKey:z.string().trim().min(1).max(160).default(DEFAULT_AUCTION_ITEM_KEY),
        startingBid:z.number().int().min(100).max(100000000000),
        buyNowPrice:z.number().int().min(100).max(100000000000).nullable().optional(),
        minIncrement:z.number().int().min(50).max(100000000),
        durationMode:z.enum(['ROLLING_24H','ROLLING_48H','FIXED']),
        startsAt:z.string().trim().max(64).nullable().optional(),
        fixedHours:z.number().int().min(1).max(168).optional(),
        fixedEndsAt:z.string().trim().max(64).optional(),
      }).parse(body);
      const listing=await d.prepare("SELECT id,currency,type,status FROM listings WHERE id=? AND seller_id=? AND type='WTA' AND status IN ('ACTIVE','PAUSED')").bind(id,p.id).first<{id:string;currency:string;type:string;status:string}>();
      if(!listing)throw new HttpError(404,'Auction listing not found or unavailable to edit.');
      const slot=await d.prepare('SELECT starting_bid AS startingBid,current_bid AS currentBid,highest_bidder_id AS highestBidderId,highest_bidder_name AS highestBidderName,bid_count AS bidCount,min_increment AS minIncrement,duration_mode AS durationMode,starts_at AS startsAt,ends_at AS endsAt,status FROM market_auctions WHERE listing_id=? AND item_key=?').bind(id,input.itemKey).first<{startingBid:number;currentBid:number;highestBidderId:string|null;highestBidderName:string|null;bidCount:number;minIncrement:number;durationMode:string;startsAt:string|null;endsAt:string;status:string}>();
      if(!slot||slot.status!=='ACTIVE')throw new HttpError(409,'This auction has already ended.');
      if(Number(slot.bidCount)>0){
        const liveFloor=Math.max(Number(slot.startingBid)||0,Number(slot.currentBid)||0);
        const buyNowPrice=input.buyNowPrice??null;
        if(buyNowPrice!==null&&buyNowPrice<=liveFloor){
          throw new HttpError(400,'Buy Out price must be higher than the current bid.');
        }
        const updated=await d.prepare(`UPDATE market_auctions SET buy_now_price=?,updated_at=CURRENT_TIMESTAMP WHERE listing_id=? AND item_key=? AND status='ACTIVE'`).bind(buyNowPrice,id,input.itemKey).run();
        if(!updated.meta.changes)throw new HttpError(409,'This auction has already ended.');
        const stub=getAuctionRoomStub(id,input.itemKey);
        if(stub){
          await stub.fetch('https://auction.internal/init',{
            method:'POST',
            headers:{'content-type':'application/json'},
            body:JSON.stringify({
              listingId:id,
              itemKey:input.itemKey,
              sellerId:p.id,
              startingBid:Number(slot.startingBid),
              buyNowPrice,
              minIncrement:Number(slot.minIncrement),
              currentBid:Number(slot.currentBid),
              highestBidderId:slot.highestBidderId,
              highestBidderName:slot.highestBidderName,
              bidCount:Number(slot.bidCount),
              durationMode:slot.durationMode,
              startsAt:slot.startsAt,
              endsAt:slot.endsAt,
              endsAtMs:Date.parse(slot.endsAt),
              status:'ACTIVE',
            }),
          }).catch(()=>undefined);
        }
        return Response.json({
          ok:true,
          auction:{
            listingId:id,
            itemKey:input.itemKey,
            sellerId:p.id,
            startingBid:Number(slot.startingBid),
            buyNowPrice,
            minIncrement:Number(slot.minIncrement),
            currentBid:Number(slot.currentBid),
            highestBidderId:slot.highestBidderId,
            highestBidderName:slot.highestBidderName,
            bidCount:Number(slot.bidCount),
            durationMode:slot.durationMode as 'ROLLING_24H'|'ROLLING_48H'|'FIXED',
            startsAt:slot.startsAt,
            endsAt:slot.endsAt,
            status:'ACTIVE',
            winnerOrderId:null,
          },
        });
      }
      const minStart=listing.currency==='USD'?100:1000;
      const minStep=listing.currency==='USD'?50:1000;
      if(input.startingBid<minStart)throw new HttpError(400,listing.currency==='USD'?'Minimum starting bid is $1.00.':'Minimum starting bid is Rp 1.000.');
      if(input.minIncrement<minStep)throw new HttpError(400,listing.currency==='USD'?'Minimum bid increment is $0.50.':'Minimum bid increment is Rp 1.000.');
      if(input.buyNowPrice&&input.buyNowPrice<=input.startingBid)throw new HttpError(400,'Buy Out price must be higher than the starting bid.');
      let startsAt:string|null=null;
      let anchorMs=Date.now();
      if(input.startsAt){
        const isPro=p.tier==='pro';
        const isAnnual=isPro&&p.pro_billing_period==='yearly';
        const maxScheduleDays=isAnnual?MARKET_PRO_ANNUAL_AUCTION_SCHEDULE_DAYS:isPro?MARKET_PRO_MONTHLY_AUCTION_SCHEDULE_DAYS:MARKET_FREE_AUCTION_SCHEDULE_DAYS;
        const check=validateScheduledStartAt(input.startsAt,Date.now(),maxScheduleDays);
        if(!check.ok)throw new HttpError(400,check.error);
        startsAt=new Date(check.startsAtMs).toISOString();
        anchorMs=check.startsAtMs;
      }
      if(input.durationMode==='FIXED'&&input.fixedEndsAt){
        const endCheck=validateFixedAuctionEndsAt(input.fixedEndsAt);
        if(!endCheck.ok)throw new HttpError(400,endCheck.error);
      }
      const endsAtMs=computeInitialAuctionEndsAtMs(input.durationMode,anchorMs,input.fixedHours,input.fixedEndsAt);
      const endsAt=new Date(endsAtMs).toISOString();
      const buyNowPrice=input.buyNowPrice&&input.buyNowPrice>input.startingBid?input.buyNowPrice:null;
      const changed=await d.prepare(`UPDATE market_auctions
        SET starting_bid=?,buy_now_price=?,min_increment=?,duration_mode=?,starts_at=?,ends_at=?,updated_at=CURRENT_TIMESTAMP
        WHERE listing_id=? AND item_key=? AND status='ACTIVE' AND bid_count=0`).bind(
        input.startingBid,
        buyNowPrice,
        input.minIncrement,
        input.durationMode,
        startsAt,
        endsAt,
        id,
        input.itemKey,
      ).run();
      if(!changed.meta.changes)throw new HttpError(409,'Bidding has already started on this auction.');
      const minBidRow=await d.prepare("SELECT MIN(CASE WHEN bid_count>0 THEN current_bid ELSE starting_bid END) AS minBid,MAX(ends_at) AS maxEnds FROM market_auctions WHERE listing_id=? AND status='ACTIVE'").bind(id).first<{minBid:number|null;maxEnds:string|null}>();
      await d.prepare('UPDATE listings SET amount=COALESCE(?,amount),expires_at=COALESCE(?,expires_at) WHERE id=?').bind(minBidRow?.minBid??input.startingBid,minBidRow?.maxEnds??endsAt,id).run();
      const stub=getAuctionRoomStub(id,input.itemKey);
      if(stub){
        await stub.fetch('https://auction.internal/init',{
          method:'POST',
          headers:{'content-type':'application/json'},
          body:JSON.stringify({
            listingId:id,
            itemKey:input.itemKey,
            sellerId:p.id,
            startingBid:input.startingBid,
            buyNowPrice,
            minIncrement:input.minIncrement,
            currentBid:0,
            highestBidderId:null,
            highestBidderName:null,
            bidCount:0,
            durationMode:input.durationMode,
            startsAt,
            endsAt,
            endsAtMs,
            status:'ACTIVE',
          }),
        }).catch(()=>undefined);
      }
      return Response.json({
        ok:true,
        auction:{
          listingId:id,
          itemKey:input.itemKey,
          sellerId:p.id,
          startingBid:input.startingBid,
          buyNowPrice,
          minIncrement:input.minIncrement,
          currentBid:0,
          highestBidderId:null,
          highestBidderName:null,
          bidCount:0,
          durationMode:input.durationMode,
          startsAt,
          endsAt,
          status:'ACTIVE',
          winnerOrderId:null,
        },
      });
    }
    if(body.action!=='pause'&&body.action!=='resume')throw new HttpError(400,'Choose pause or resume.');
    const d=db();
    const listing=await d.prepare('SELECT id,status,expires_at,printing_id AS printingId,instance_id AS instanceId,sealed_product_id AS sealedProductId,quantity,items FROM listings WHERE id=? AND seller_id=?').bind(id,p.id).first<{id:string;status:string;expires_at:string|null;printingId:string|null;instanceId:string|null;sealedProductId:string|null;quantity:number;items:string|null}>();
    if(!listing)throw new HttpError(404,'Listing not found or you do not have permission to manage it.');
    if(body.action==='pause'){
      if(listing.status!=='ACTIVE')throw new HttpError(400,'Only active listings can be paused.');
      const activeBid=await d.prepare("SELECT 1 AS found FROM market_auctions WHERE listing_id=? AND status='ACTIVE' AND bid_count>0 LIMIT 1").bind(id).first<{found:number}>().catch(()=>null);
      if(activeBid)throw new HttpError(409,'An active auction with bids cannot be paused until it finishes.');
      const changed=await d.prepare("UPDATE listings SET status='PAUSED' WHERE id=? AND seller_id=? AND status='ACTIVE'").bind(id,p.id).run();
      if(!changed.meta.changes)throw new HttpError(409,'This listing changed before it could be paused. Refresh and try again.');
      return Response.json({ok:true,id,status:'PAUSED'});
    }
    if(listing.status!=='PAUSED'&&listing.status!=='CLOSED')throw new HttpError(400,'Only paused or closed listings can be resumed.');
    const policy=await getDynamicListingPolicy(p.tier,d,p.pro_billing_period);
    const activeCount=await d.prepare("SELECT COUNT(*) AS total FROM listings WHERE seller_id=? AND status='ACTIVE' AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) AND id<>?").bind(p.id,id).first<{total:number}>();
    if((activeCount?.total??0)>=policy.maxActiveListings)throw new HttpError(400,`You have reached the limit of ${policy.maxActiveListings} active listings for your account.`);
    const entries=listing.items?JSON.parse(listing.items) as {instanceId?:string;printingId?:string;quantity?:number;sealedProductId?:string}[]:[];
    const cardEntries=entries.filter((entry):entry is {instanceId?:string;printingId:string;quantity:number;sealedProductId?:string}=>!entry.sealedProductId&&typeof entry.printingId==='string'&&Number.isInteger(entry.quantity));
    if(cardEntries.length)await enforceMarketListingLimits(d,cardEntries,policy);
    else if(!listing.sealedProductId&&listing.quantity>policy.maxCopiesPerCard)throw new HttpError(400,`A listing can include up to ${policy.maxCopiesPerCard} copy of this card.`);
    const needed=new Map<string,number>();
    for(const entry of cardEntries){if(entry.instanceId&&entry.quantity)needed.set(entry.instanceId,(needed.get(entry.instanceId)??0)+entry.quantity)}
    if(!needed.size&&listing.instanceId)needed.set(listing.instanceId,listing.quantity);
    for(const [instanceId,quantity] of needed){
      const owned=await d.prepare('SELECT quantity FROM collectible_instances WHERE id=? AND owner_id=? AND deleted_at IS NULL').bind(instanceId,p.id).first<{quantity:number}>();
      if(!owned||quantity>owned.quantity)throw new HttpError(409,'The Vault no longer has enough copies to resume this listing.');
      const reserved=await d.prepare(`SELECT
        COALESCE((SELECT SUM(CASE WHEN items IS NULL THEN quantity ELSE 0 END) FROM listings WHERE instance_id=? AND status='ACTIVE' AND id!=? AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)),0)
        + COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER)) FROM listings l,json_each(l.items) entry WHERE json_extract(entry.value,'$.instanceId')=? AND l.status='ACTIVE' AND l.id!=? AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)
        + COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER)) FROM checkout_orders o,json_each(o.items) entry WHERE json_extract(entry.value,'$.instanceId')=? AND o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP))),0) AS quantity`).bind(instanceId,id,instanceId,id,instanceId).first<{quantity:number}>();
      if(quantity+(reserved?.quantity??0)>owned.quantity)throw new HttpError(409,'Some copies are already reserved by another active listing.');
    }
    const expiresAt=listing.expires_at&&new Date(`${listing.expires_at.replace(' ','T')}Z`).getTime()>Date.now()?listing.expires_at:computeListingExpiration(policy.durationDays);
    const requested=JSON.stringify([...needed].map(([instanceId,quantity])=>({instanceId,quantity})));
    const changed=await d.prepare(`UPDATE listings SET status='ACTIVE',expires_at=?
      WHERE id=? AND seller_id=? AND status IN ('PAUSED','CLOSED')
      AND NOT EXISTS(
        SELECT 1 FROM json_each(?) requested
        WHERE CAST(json_extract(requested.value,'$.quantity') AS INTEGER) >
          COALESCE((SELECT c.quantity FROM collectible_instances c
            WHERE c.id=json_extract(requested.value,'$.instanceId') AND c.owner_id=? AND c.deleted_at IS NULL),0)
          - COALESCE((SELECT SUM(CASE WHEN l.items IS NULL THEN l.quantity ELSE 0 END)
            FROM listings l WHERE l.seller_id=? AND l.instance_id=json_extract(requested.value,'$.instanceId')
              AND l.status='ACTIVE' AND l.id!=? AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)
          - COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER))
            FROM listings l,json_each(l.items) entry
            WHERE l.seller_id=? AND json_extract(entry.value,'$.instanceId')=json_extract(requested.value,'$.instanceId')
              AND l.status='ACTIVE' AND l.id!=? AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)
          - COALESCE((SELECT SUM(CAST(json_extract(order_item.value,'$.quantity') AS INTEGER))
            FROM checkout_orders o,json_each(o.items) order_item
            WHERE (json_extract(order_item.value,'$.instanceId')=json_extract(requested.value,'$.instanceId')
              OR (json_extract(order_item.value,'$.instanceId') IS NULL AND (json_extract(order_item.value,'$.listingId')=?
                OR (json_extract(order_item.value,'$.listingId') IS NULL AND o.listing_id=?))))
              AND o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP))),0)
      )`).bind(expiresAt,id,p.id,requested,p.id,p.id,id,p.id,id,id,id).run();
    if(!changed.meta.changes)throw new HttpError(409,'Some copies are no longer available to resume this listing. Refresh and try again.');
    after(()=>notifyListingWatchers(id));
    return Response.json({ok:true,id,status:'ACTIVE',expiresAt});
  }catch(error){return errorResponse(error)}
}
