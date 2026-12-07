import {enabledShippingCouriers} from '@/lib/shipping/couriers';
import {sealedDisplayCard} from '@/lib/market/sealed-products';
import {env} from 'cloudflare:workers';
(globalThis as Record<string,unknown>).__vivreplayGetCfEnv=()=>env;
import {getCurrentUser} from '@/lib/server/auth';
import type {Card} from '@/packages/card-data/catalog';
import type {CollectionItem,SavedDeck,Listing} from '@/packages/domain';
import {normalizeListingItemPrices} from '@/lib/market/normalize-listing-prices';
import {generalMarketCategoryLabel} from '@/lib/market/general-products';
import {getAuctionSlotsMap} from '@/lib/server/auctions';
import {getActiveBoostMap} from '@/lib/server/listing-boosts';
export function db(){if(!env.DB)throw new Error('Persistent storage is unavailable. Please retry shortly.');return env.DB;}
function defaultUsername(email: string | undefined, id: string): string {
  if (!email) return `player-${id.slice(0, 8)}`;
  const prefix = (email.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!prefix) return `player-${id.slice(0, 8)}`;
  const clean = prefix.length < 3 ? `user-${prefix}` : prefix;
  return clean.slice(0, 24);
}

async function profileFor(auth:NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>){
  const d=db();
  await d.prepare("UPDATE profiles SET tier='free' WHERE auth_subject=? AND tier='pro' AND pro_expires_at IS NOT NULL AND pro_expires_at<=CURRENT_TIMESTAMP").bind(auth.id).run().catch(()=>undefined);
  let p=await d.prepare('SELECT * FROM profiles WHERE auth_subject=?').bind(auth.id).first<Record<string,string>>();
  if(!p){
    const id=crypto.randomUUID();
    let username=auth.username?.toLowerCase()||defaultUsername(auth.email, id);
    const existing=await d.prepare('SELECT id FROM profiles WHERE username=?').bind(username).first();
    if(existing){
      username=`${username.slice(0, 20)}-${id.slice(0, 4)}`;
    }
    await d.prepare('INSERT OR IGNORE INTO profiles (id,auth_subject,username,display_name) VALUES (?,?,?,?)').bind(id,auth.id,username,auth.name||username||'New collector').run();
    p=await d.prepare('SELECT * FROM profiles WHERE auth_subject=?').bind(auth.id).first<Record<string,string>>();
  }
  return p!;
}
export async function user(){const auth=await getCurrentUser();if(!auth)throw new HttpError(401,'Sign in to save to your account.');return profileFor(auth);}
export async function optionalUser(){const auth=await getCurrentUser();return auth?profileFor(auth):null;}
export class HttpError extends Error{constructor(public status:number,message:string){super(message)}}
export function errorResponse(e:unknown){
  if(e instanceof HttpError)return Response.json({error:e.message},{status:e.status});
  if(e instanceof Error&&e.name==='ZodError')return Response.json({error:'Please check the form values.'},{status:400});
  const message=e instanceof Error?e.message:'';
  if(/daily.*(?:(?:row|request)\s+)?(?:read|write).*limit|(?:read|write).*limit.*daily|exceed(?:ed|ing).*daily.*(?:read|write|row|request)|daily.*limit|too many requests.*database|database.*temporarily blocked|D1.*(?:row|request).*(?:limit|blocked|temporar)|(?:row|request).*(?:limit|blocked).*D1|maximum.*(?:rows|requests).*(?:day|daily)/i.test(message)){
    const now=new Date();
    const nextReset=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1);
    const retryAfter=Math.max(1,Math.ceil((nextReset-now.getTime())/1000));
    console.error('account_storage_daily_limit',message);
    return Response.json({error:'The Market data service has reached today’s database usage limit. Please try again after midnight UTC.'},{status:503,headers:{'Retry-After':String(retryAfter),'Cache-Control':'no-store'}});
  }
  console.error('request_failed',message||'Unknown error');
  return Response.json({error:'We could not save this change. Please try again.'},{status:500});
}
export function guard(request:Request){const origin=request.headers.get('origin');if(origin&&new URL(request.url).origin!==origin)throw new HttpError(403,'Cross-site changes are not allowed.');if(Number(request.headers.get('content-length')||0)>100000)throw new HttpError(413,'Request is too large.');}
async function consolidateRawStacks(ownerId:string){
  const rows=(await db().prepare(`SELECT c.id,c.printing_id AS printingId,c.condition,c.currency,c.quantity,c.acquisition_amount AS acquisitionAmount,c.visibility,c.acquired_at AS acquiredAt,c.notes
    FROM collectible_instances c WHERE c.owner_id=? AND c.type='RAW' AND c.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.status IN ('ACTIVE','PAUSED') AND (l.instance_id=c.id OR EXISTS(SELECT 1 FROM json_each(l.items) entry WHERE json_extract(entry.value,'$.instanceId')=c.id))) ORDER BY c.created_at,c.id`).bind(ownerId).all<{id:string;printingId:string;condition:string;currency:string;quantity:number;acquisitionAmount:number;visibility:string;acquiredAt:string|null;notes:string|null}>()).results;
  const groups=new Map<string,typeof rows>();
  for(const row of rows){const key=`${row.printingId}\u0000${row.condition}\u0000${row.currency}`;const group=groups.get(key)??[];group.push(row);groups.set(key,group);}
  const statements=[];
  for(const group of groups.values()){
    if(group.length<2)continue;
    const [keeper,...duplicates]=group;
    const quantity=group.reduce((sum,row)=>sum+row.quantity,0);
    const acquisitionAmount=group.reduce((sum,row)=>sum+row.acquisitionAmount,0);
    const visibility=group.some(row=>row.visibility==='private')?'private':group.some(row=>row.visibility==='marketplace-only')?'marketplace-only':'public';
    const acquiredAt=group.map(row=>row.acquiredAt).filter((value):value is string=>Boolean(value)).sort()[0]??null;
    const notes=[...new Set(group.map(row=>row.notes?.trim()).filter((value):value is string=>Boolean(value)))].join('\n').slice(0,2000)||null;
    statements.push(db().prepare('UPDATE collectible_instances SET quantity=?,acquisition_amount=?,visibility=?,acquired_at=COALESCE(?,acquired_at),notes=? WHERE id=? AND owner_id=?').bind(quantity,acquisitionAmount,visibility,acquiredAt,notes,keeper.id,ownerId));
    for(const duplicate of duplicates)statements.push(db().prepare('UPDATE collectible_instances SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=?').bind(duplicate.id,ownerId));
  }
  if(statements.length)await db().batch(statements);
}
export async function collection(ownerId:string){
  await consolidateRawStacks(ownerId);
  const rows=(await db().prepare(`
    SELECT c.id,c.printing_id AS printingId,c.type,c.quantity,c.condition,c.visibility,c.acquisition_amount AS acquisitionAmount,c.market_value_estimate AS marketValueEstimate,c.currency,c.acquired_at AS acquiredAt,c.notes,
      p.name AS provider,g.grade,g.certification,g.subgrades,g.population,g.verification_status AS verificationStatus,g.verification_source AS verificationSource,
      COALESCE((SELECT SUM(CASE WHEN l.items IS NULL THEN l.quantity ELSE 0 END) FROM listings l WHERE l.instance_id=c.id AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0)+COALESCE((SELECT SUM(CAST(json_extract(entry.value,'$.quantity') AS INTEGER)) FROM listings l,json_each(l.items) entry WHERE json_extract(entry.value,'$.instanceId')=c.id AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP)),0) AS listedQuantity,
      COALESCE((SELECT l.id FROM listings l WHERE l.instance_id=c.id AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP) ORDER BY l.created_at DESC LIMIT 1),(SELECT l.id FROM listings l,json_each(l.items) entry WHERE json_extract(entry.value,'$.instanceId')=c.id AND l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at>CURRENT_TIMESTAMP) ORDER BY l.created_at DESC LIMIT 1)) AS activeListingId,
      cp.language,cp.variant,cp.printing_code AS printingCode,cp.image_url AS imageUrl,cp.set_code AS setCode,cp.rarity,
      ci.id AS identityId,ci.code,ci.name AS cardName,ci.color,ci.type AS cardType,ci.cost,ci.power,ci.effect,game.slug AS gameSlug
    FROM collectible_instances c
    LEFT JOIN graded_cards g ON g.instance_id=c.id
    LEFT JOIN grading_providers p ON p.id=g.provider_id
    LEFT JOIN card_printings cp ON cp.id=c.printing_id
    LEFT JOIN card_identities ci ON ci.id=cp.identity_id
    LEFT JOIN games game ON game.id=ci.game_id
    WHERE c.owner_id=? AND c.deleted_at IS NULL ORDER BY c.created_at DESC
  `).bind(ownerId).all<CollectionItem & {subgrades?:string|Record<string,unknown>;population?:string|Record<string,unknown>;language?:string;variant?:string;printingCode?:string;imageUrl?:string;setCode?:string;rarity?:string;identityId?:string;code?:string;cardName?:string;color?:string;cardType?:string;cost?:number;power?:number;effect?:string;gameSlug?:string}>()).results;
  const identityIds=[...new Set(rows.map(row=>(row as typeof row & {identityId?:string}).identityId).filter((id):id is string=>Boolean(id)))];
  const printingMap=new Map<string,Array<{id:string;language:string;variant:string;printing_code?:string;card_image_url?:string|null;rarity?:string;set_code?:string;set_name?:string;sub_types?:string[]|string|null;illustrator?:string}>>();
  for(let offset=0;offset<identityIds.length;offset+=100){
    const chunk=identityIds.slice(offset,offset+100);
    const placeholders=chunk.map(()=>'?').join(',');
    const available=await db().prepare(`SELECT id,identity_id AS identityId,language,variant,printing_code AS printingCode,image_url AS imageUrl,rarity,set_code AS setCode FROM card_printings WHERE identity_id IN (${placeholders}) ORDER BY language,variant`).bind(...chunk).all<{id:string;identityId:string;language:string;variant:string;printingCode?:string;imageUrl?:string|null;rarity?:string;setCode?:string}>();
    for(const printing of available.results){const values=printingMap.get(printing.identityId)??[];values.push({id:printing.id,language:printing.language,variant:printing.variant,printing_code:printing.printingCode,card_image_url:printing.imageUrl,rarity:printing.rarity,set_code:printing.setCode});printingMap.set(printing.identityId,values);}
  }
  const codes=[...new Set(rows.map(row=>(row as typeof row & {code?:string}).code?.toUpperCase()).filter((code):code is string=>Boolean(code)))];
  const tcgPrintingMap=new Map<string,Array<{id:string;language:string;variant:string;printing_code?:string;card_image_url?:string|null;rarity?:string;set_code?:string;set_name?:string;sub_types?:string|null;illustrator?:string}>>();
  try{
    for(let offset=0;offset<codes.length;offset+=100){
      const chunk=codes.slice(offset,offset+100);
      const placeholders=chunk.map(()=>'?').join(',');
      const available=await db().prepare(`SELECT p.id,i.code,p.language,p.variant,p.printing_code,p.rarity,p.set_code,p.set_name,p.sub_types,p.card_image_url,json_extract(p.source_payload,'$.illustrator') AS illustrator,a.object_key AS objectKey
        FROM tcg_card_printings p JOIN tcg_card_identities i ON i.id=p.identity_id
        LEFT JOIN tcg_card_assets a ON a.printing_id=p.id AND a.kind='small'
        WHERE i.code IN (${placeholders}) ORDER BY p.language,p.set_code,p.variant,p.printing_code`).bind(...chunk).all<{id:string;code:string;language:string;variant:string|null;printing_code:string|null;rarity:string|null;set_code:string|null;set_name:string|null;sub_types:string|null;illustrator:string|null;card_image_url:string|null;objectKey:string|null}>();
      for(const printing of available.results){
        const key=printing.code.toUpperCase();
        const values=tcgPrintingMap.get(key)??[];
        const objectKey=printing.objectKey;
        const imageUrl=objectKey?`/${objectKey.replace(/^one-piece\/([^/]+)\//,(_match,setCode:string)=>`${setCode.replaceAll('-','')}/`)}`:printing.card_image_url;
        values.push({id:printing.id,language:printing.language,variant:printing.variant??'Standard',printing_code:printing.printing_code??undefined,card_image_url:imageUrl,rarity:printing.rarity??undefined,set_code:printing.set_code??undefined,set_name:printing.set_name??undefined,sub_types:printing.sub_types??undefined,illustrator:printing.illustrator??undefined});
        tcgPrintingMap.set(key,values);
      }
    }
  }catch{tcgPrintingMap.clear();}
  return rows.map(row=>{
    const availableByPrinting=new Map<string,{id:string;language:string;variant:string;printing_code?:string;card_image_url?:string|null;rarity?:string;set_code?:string;set_name?:string;sub_types?:string[]|string|null;illustrator?:string}>();
    for(const printing of [...(printingMap.get(row.identityId??'')??[]),...(tcgPrintingMap.get(row.code?.toUpperCase()??'')??[])]){
      const key=`${printing.language}|${printing.set_code}|${printing.variant}|${printing.printing_code}`;
      const existing=availableByPrinting.get(key);
      if(!existing){availableByPrinting.set(key,printing);continue;}
      const candidateIsSelected=String(printing.id)===String(row.printingId);
      const existingIsSelected=String(existing.id)===String(row.printingId);
      availableByPrinting.set(key,{
        ...existing,
        ...printing,
        id:candidateIsSelected||!existingIsSelected?printing.id:existing.id,
        rarity:printing.rarity||existing.rarity,
        card_image_url:printing.card_image_url||existing.card_image_url,
        printing_code:printing.printing_code||existing.printing_code,
        set_code:printing.set_code||existing.set_code,
        set_name:printing.set_name||existing.set_name,
        sub_types:printing.sub_types||existing.sub_types,
        illustrator:printing.illustrator||existing.illustrator,
      });
    }
    const availablePrintings=[...availableByPrinting.values()];
    if(!availablePrintings.length&&row.code)availablePrintings.push({id:row.printingId,language:row.language??'EN',variant:row.variant??'Standard',printing_code:row.printingCode??row.code,card_image_url:row.imageUrl,rarity:row.rarity,set_code:row.setCode});
    return {...row,
    subgrades:typeof row.subgrades==='string'?JSON.parse(row.subgrades):row.subgrades,
    population:typeof row.population==='string'?JSON.parse(row.population):row.population,
    card:row.code?{
      id:row.identityId??row.printingId,code:row.code,name:row.cardName??row.code,color:row.color??'Red',type:row.cardType??'Character',cost:row.cost??0,power:row.power??0,rarity:row.rarity??'',effect:row.effect??'',imageUrl:row.imageUrl,imageSource:'external',setCode:row.setCode,language:row.language,printingCode:row.printingCode??row.code,variant:row.variant,
      availablePrintings,gameSlug:row.gameSlug??'one-piece',
    }:undefined,
  }}) as CollectionItem[];
}
export async function savedDecks(ownerId:string){const rows=(await db().prepare(`SELECT d.id,d.name,d.visibility,v.id AS versionId,v.number AS version,v.leader_id AS leaderId FROM decks d JOIN deck_versions v ON v.deck_id=d.id WHERE d.owner_id=? AND d.deleted_at IS NULL AND v.number=(SELECT MAX(number) FROM deck_versions WHERE deck_id=d.id) ORDER BY d.created_at DESC`).bind(ownerId).all<Omit<SavedDeck,'cards'>>()).results;return Promise.all(rows.map(async r=>({...r,cards:(await db().prepare('SELECT card_id AS cardId,quantity FROM deck_entries WHERE version_id=?').bind(r.versionId).all<{cardId:string;quantity:number}>()).results})));}
let listingGlobalSchemaReady=false;
export async function ensureListingGlobalSchema(database:ReturnType<typeof db>){
  if(listingGlobalSchemaReady)return;
  await database.prepare("ALTER TABLE listings ADD COLUMN trade_scope TEXT NOT NULL DEFAULT 'ID_ONLY'").run().catch(()=>undefined);
  await database.prepare('ALTER TABLE listings ADD COLUMN intl_shipping_fee INTEGER').run().catch(()=>undefined);
  await database.prepare('ALTER TABLE listings ADD COLUMN intl_shipping_note TEXT').run().catch(()=>undefined);
  listingGlobalSchemaReady=true;
}

export async function market(viewerId?:string,listingIds?:string[],gameSlug?:'one-piece'|'pokemon'){
  await ensureListingGlobalSchema(db());
  const listingFilter=listingIds?.length?`AND l.id IN (${listingIds.map(()=>'?').join(',')})`:'';
  const gameFilter=gameSlug?`AND ? IN (
    SELECT sp.game_slug FROM tcg_sealed_products sp WHERE sp.id=l.sealed_product_id
    UNION SELECT fg.slug FROM card_printings fp JOIN card_identities fi ON fi.id=fp.identity_id JOIN games fg ON fg.id=fi.game_id WHERE fp.id=l.printing_id
    UNION
    SELECT bg.slug FROM json_each(l.items) entry JOIN card_printings bp ON bp.id=json_extract(entry.value,'$.printingId') JOIN card_identities bi ON bi.id=bp.identity_id JOIN games bg ON bg.id=bi.game_id
  )`:'';
  const listingLimit=listingIds?.length??100;
  const rows = (await db().prepare(`
    SELECT
      l.id,
      COALESCE(l.printing_id,l.sealed_product_id) AS printingId,
      l.title,
      l.amount,
      l.currency,
      COALESCE(l.trade_scope,'ID_ONLY') AS tradeScope,
      l.intl_shipping_fee AS intlShippingFee,
      l.intl_shipping_note AS intlShippingNote,
      l.quantity,
      l.condition,
      l.type,
      l.status,
      l.negotiable,
      COALESCE(l.seller_covers_buyer_fee,0) AS sellerCoversBuyerFee,
      COALESCE(o.city,l.city) AS city,
      l.created_at AS createdAt,
      l.expires_at AS expiresAt,
      l.items AS itemsJson,
      o.label AS shippingOriginLabel,
      p.display_name AS seller,
      p.username AS sellerUsername,
      l.seller_id AS sellerId,
      cp.image_url AS cardImageUrl,
      cp.language AS cardLanguage,
      COALESCE(cp.rarity,tcp.rarity) AS cardRarity,
      cp.set_code AS cardSetCode,
      cp.variant AS cardVariant,
      tcp.printing_code AS catalogPrintingCode,
      tca.object_key AS catalogAssetPath,
      ci.id AS cardIdentityId,
      ci.code AS cardCode,
      ci.name AS cardName,
      ci.color AS cardColor,
      ci.type AS cardType,
      ci.cost AS cardCost,
      ci.power AS cardPower,
      ci.effect AS cardEffect,
      cg.slug AS cardGameSlug
    FROM listings l
    JOIN profiles p ON p.id=l.seller_id
    LEFT JOIN card_printings cp ON cp.id=l.printing_id
    LEFT JOIN tcg_card_printings tcp ON tcp.id=l.printing_id
    LEFT JOIN tcg_card_assets tca ON tca.printing_id=tcp.id AND tca.kind='small'
    LEFT JOIN card_identities ci ON ci.id=cp.identity_id
    LEFT JOIN games cg ON cg.id=ci.game_id
    LEFT JOIN seller_shipping_origins o ON o.owner_id=l.seller_id
    WHERE (l.status='ACTIVE' AND (l.expires_at IS NULL OR l.expires_at > CURRENT_TIMESTAMP)
      ${listingIds?.length?`OR (l.type='WTA' AND l.status IN ('ENDED','RESERVED','SOLD'))`:''}
      OR (l.status='SOLD' AND EXISTS(SELECT 1 FROM checkout_orders sale WHERE sale.kind='MARKET' AND (sale.listing_id=l.id OR EXISTS(SELECT 1 FROM json_each(sale.items) sale_item WHERE json_extract(sale_item.value,'$.listingId')=l.id)) AND (sale.status IN ('PAID','DISPUTED','RECEIVING') OR (sale.status='SHIPPED' AND (sale.delivered_at IS NULL OR sale.delivered_at>datetime('now','-48 hours')))))))
      ${listingFilter}
      ${gameFilter}
    ORDER BY l.created_at DESC
    LIMIT ${listingLimit}
  `).bind(...(listingIds??[]),...(gameSlug?[gameSlug]:[])).all<{
    id:string;
    printingId:string;
    title:string;
    amount:number;
    currency:string;
    tradeScope?:string;
    intlShippingFee?:number|null;
    intlShippingNote?:string|null;
    quantity:number;
    condition:string;
    type:string;
    status:string;
    negotiable:number;
    sellerCoversBuyerFee?:number;
    city:string;
    createdAt:string;
    expiresAt?:string;
    seller:string;
    sellerUsername?:string|null;
    sellerId:string;
    cardImageUrl?:string;
    cardLanguage?:string;
    cardRarity?:string;
    cardSetCode?:string;
    cardVariant?:string;
    catalogPrintingCode?:string|null;
    catalogAssetPath?:string|null;
    cardIdentityId?:string;
    cardCode?:string;
    cardName?:string;
    cardColor?:string;
    cardType?:string;
    cardCost?:number;
    cardPower?:number;
    cardEffect?:string;
    cardGameSlug?:string;
    itemsJson?:string;
    shippingOriginLabel?:string|null;
  }>()).results;

  const gradedInstanceIds=[...new Set(rows.flatMap(row=>{
    try{
      const items=JSON.parse(row.itemsJson??'[]') as unknown;
      return Array.isArray(items)?items.filter((item):item is {instanceId:string;productType?:string;slabLabelStyle?:string}=>Boolean(item&&typeof item==='object'&&typeof (item as {instanceId?:unknown}).instanceId==='string'&&(item as {productType?:unknown}).productType==='GRADED')).map(item=>item.instanceId):[];
    }catch{return [];}
  }))];
  const slabLabelStyles=new Map<string,'clear'|'standard'>();
  for(let offset=0;offset<gradedInstanceIds.length;offset+=80){
    const chunk=gradedInstanceIds.slice(offset,offset+80);
    const labelRows=(await db().prepare(`SELECT instance_id AS instanceId,subgrades FROM graded_cards WHERE instance_id IN (${chunk.map(()=>'?').join(',')})`).bind(...chunk).all<{instanceId:string;subgrades:string|Record<string,unknown>|null}>()).results;
    for(const row of labelRows){
      let subgrades:Record<string,unknown>={};
      try{subgrades=typeof row.subgrades==='string'?JSON.parse(row.subgrades) as Record<string,unknown>:row.subgrades??{};}catch{}
      slabLabelStyles.set(row.instanceId,String(subgrades.__labelStyle??'standard').toLowerCase()==='clear'?'clear':'standard');
    }
  }

  const pendingSoldRows=rows.length?(await db().prepare(`SELECT COALESCE(json_extract(j.value,'$.listingId'),o.listing_id) AS listingId,json_extract(j.value,'$.printingId') AS printingId,SUM(CAST(json_extract(j.value,'$.quantity') AS INTEGER)) AS quantity,MAX(CAST(json_extract(j.value,'$.unitAmount') AS INTEGER)) AS unitAmount,MAX(json_extract(j.value,'$.condition')) AS condition FROM checkout_orders o,json_each(o.items) j WHERE o.kind='MARKET' AND (o.status IN ('PAID','DISPUTED','RECEIVING') OR (o.status='SHIPPED' AND (o.delivered_at IS NULL OR o.delivered_at>datetime('now','-48 hours')))) AND COALESCE(json_extract(j.value,'$.listingId'),o.listing_id) IN (${rows.map(()=>'?').join(',')}) GROUP BY listingId,printingId`).bind(...rows.map(row=>row.id)).all<{listingId:string;printingId:string;quantity:number;unitAmount:number|null;condition:string|null}>()).results:[];
  const soldByListing=new Map<string,typeof pendingSoldRows>();for(const item of pendingSoldRows){const group=soldByListing.get(item.listingId)??[];group.push(item);soldByListing.set(item.listingId,group)}
  const printingIds=[...new Set([...rows.flatMap(row=>{
    try{
      const items=JSON.parse(row.itemsJson??'[]') as unknown;
      return Array.isArray(items)?items.map(item=>item&&typeof item.printingId==='string'?item.printingId:'').filter(Boolean):[];
    }catch{return []}
  }),...pendingSoldRows.map(item=>item.printingId)])];
  const reservations=new Map<string,number>();
  if(rows.length){
    const ids=rows.map(row=>row.id);
    const held=(await db().prepare(`SELECT COALESCE(json_extract(j.value,'$.listingId'),o.listing_id) AS listingId,json_extract(j.value,'$.printingId') AS printingId,SUM(CAST(json_extract(j.value,'$.quantity') AS INTEGER)) AS quantity FROM checkout_orders o,json_each(o.items) j WHERE o.kind='MARKET' AND (o.status='PROCESSING' OR (o.status='PENDING_PAYMENT' AND o.expires_at>CURRENT_TIMESTAMP)) AND (COALESCE(json_extract(j.value,'$.listingId'),o.listing_id) IN (${ids.map(()=>'?').join(',')})) GROUP BY listingId,printingId`).bind(...ids).all<{listingId:string;printingId:string;quantity:number}>()).results;
    for(const item of held)reservations.set(`${item.listingId}:${item.printingId}`,Number(item.quantity)||0);
  }
  const bundleCards=new Map<string,Card>();
  const generalProducts=new Map<string,{category:string;brand?:string;model?:string;attributes?:Record<string,string>}>();
  for(const row of rows){
    let entries:unknown;try{entries=JSON.parse(row.itemsJson??'[]')}catch{}
    if(!Array.isArray(entries))continue;
    for(const entry of entries){
      if(!entry||typeof entry!=='object')continue;
      const item=entry as {printingId?:unknown;productType?:unknown;generalProduct?:unknown;photoIds?:unknown};
      if(item.productType!=='GENERAL'||typeof item.printingId!=='string'||!item.generalProduct||typeof item.generalProduct!=='object')continue;
      const details=item.generalProduct as {category?:unknown;brand?:unknown;model?:unknown;attributes?:unknown};
      const categoryKey=typeof details.category==='string'?details.category:'HOBBY';
      const category=generalMarketCategoryLabel(categoryKey);
      const brand=typeof details.brand==='string'?details.brand:undefined;
      const model=typeof details.model==='string'?details.model:undefined;
      const attributes=details.attributes&&typeof details.attributes==='object'?details.attributes as Record<string,string>:undefined;
      generalProducts.set(item.printingId,{category:categoryKey,brand,model,attributes});
      const photo=Array.isArray(item.photoIds)&&typeof item.photoIds[0]==='string'?'/api/market/product-photos/'+item.photoIds[0]:undefined;
      const title=typeof (entry as {name?:unknown}).name==='string'?(entry as {name:string}).name:rows.find(candidate=>candidate.printingId===item.printingId)?.title??'Item';
      bundleCards.set(item.printingId,{id:item.printingId,code:'',name:title,color:'',type:'Character',cost:0,power:0,rarity:'',art:0,effect:'',imageUrl:photo,imageSource:'external',setCode:category,language:'',variant:[brand,model].filter(Boolean).join(' ')||undefined} as Card);
    }
  }
  for(const id of printingIds){const product=sealedDisplayCard(id);if(product)bundleCards.set(id,product);}
  for(let offset=0;offset<printingIds.length;offset+=80){
    const chunk=printingIds.slice(offset,offset+80);
    const printingRows=(await db().prepare(`SELECT p.id AS printingId,p.image_url AS imageUrl,p.language,p.variant,p.printing_code AS printingCode,COALESCE(p.rarity,tcp.rarity) AS rarity,p.set_code AS setCode,i.id AS identityId,i.code,i.name,i.color,i.type,i.cost,i.power,i.effect,g.slug AS gameSlug,tcp.printing_code AS catalogPrintingCode,tca.object_key AS assetPath FROM card_printings p LEFT JOIN card_identities i ON i.id=p.identity_id LEFT JOIN games g ON g.id=i.game_id LEFT JOIN tcg_card_printings tcp ON tcp.id=p.id LEFT JOIN tcg_card_assets tca ON tca.printing_id=tcp.id AND tca.kind='small' WHERE p.id IN (${chunk.map(()=>'?').join(',')})`).bind(...chunk).all<{printingId:string;imageUrl:string|null;language:string;variant:string|null;printingCode:string|null;rarity:string|null;setCode:string|null;identityId:string|null;code:string|null;name:string|null;color:string|null;type:string|null;cost:number|null;power:number|null;effect:string|null;gameSlug:string|null;catalogPrintingCode:string|null;assetPath:string|null}>()).results;
    for(const item of printingRows){
      bundleCards.set(item.printingId,{id:item.identityId??item.printingId,code:item.code??item.printingCode??item.printingId,name:item.name??item.code??item.printingCode??item.printingId,color:item.color??'Red',type:(item.type as Card['type'])??'Character',cost:item.cost??0,power:item.power??0,rarity:item.rarity??'',art:0,effect:item.effect??'',imageUrl:item.imageUrl??undefined,imageSource:'external',setCode:item.setCode??undefined,language:item.language,printingCode:item.catalogPrintingCode??item.printingCode??item.code??undefined,assetPath:item.assetPath??undefined,variant:item.variant??'Standard',gameSlug:item.gameSlug==='pokemon'?'pokemon':'one-piece'} as Card);
    }
  }

  const wtaIds=rows.filter(row=>row.type==='WTA').map(row=>row.id);
  const [auctionSlots,boostMap]=await Promise.all([
    wtaIds.length?getAuctionSlotsMap(db(),wtaIds):Promise.resolve(new Map()),
    getActiveBoostMap(db(),rows.map(row=>row.id)),
  ]);

  const mapped=rows.map(r=>{
    const filenameCode = r.cardImageUrl ? r.cardImageUrl.split('?')[0].split('#')[0].split('/').pop()?.replace(/\.[^.]+$/, '') : undefined;
    const printingCode = r.catalogPrintingCode ?? (filenameCode&&!filenameCode.toLowerCase().startsWith('tcg-')?filenameCode:undefined) ?? r.cardCode;

    const card: (Card&{gameSlug?:string}) | undefined = (r.cardCode || r.cardImageUrl) ? {
      id: r.cardIdentityId ?? r.printingId,
      code: r.cardCode ?? '',
      name: r.cardName ?? r.title,
      color: r.cardColor ?? 'Red',
      type: (r.cardType as Card['type']) ?? 'Character',
      cost: r.cardCost ?? 0,
      power: r.cardPower ?? 0,
      rarity: r.cardRarity ?? '',
      art: 0,
      effect: r.cardEffect ?? '',
      imageUrl: r.cardImageUrl,
      imageSource: 'external',
      setCode: r.cardSetCode,
      language: r.cardLanguage,
      printingCode,
      assetPath:r.catalogAssetPath??undefined,
      variant: r.cardVariant,
      gameSlug:(r.cardGameSlug==='pokemon'?'pokemon':'one-piece'),
    } : undefined;

    const parsedItems = r.itemsJson ? (()=>{try{return JSON.parse(r.itemsJson);}catch{return undefined;}})() : undefined;
    const validItems=Array.isArray(parsedItems)?parsedItems.filter((item):item is {instanceId?:string;printingId:string;sealedProductId?:string;quantity:number;condition?:string;productType?:'RAW'|'GRADED'|'SEALED'|'GENERAL';gradingCompany?:string;grade?:string;certification?:string;unitAmount?:number;parcel?:{weight:number;length:number;width:number;height:number};photoIds?:string[];notes?:string;generalProduct?:{category:string;brand?:string;model?:string;attributes?:Record<string,string>}}=>Boolean(item&&typeof item.printingId==='string'&&Number.isInteger(item.quantity)&&item.quantity>0)):[];
    const itemQuantity=validItems.reduce((total,item)=>total+item.quantity,0)||r.quantity;
    const fallbackUnitAmount=r.amount>0?Math.max(1,Math.floor(r.amount/Math.max(1,itemQuantity))):0;
    const rawItems=validItems.length?validItems:r.status==='SOLD'?[]:[{printingId:r.printingId,quantity:r.quantity,condition:r.condition,unitAmount:fallbackUnitAmount}];
    const sourceItems=normalizeListingItemPrices(rawItems,r.amount);
    const listingSoldRows=soldByListing.get(r.id)??[];
    const soldByPrinting=new Map(listingSoldRows.map(item=>[item.printingId,item]));
    const items=[...sourceItems.map(item=>{const held=r.type==='WTS'?(reservations.get(`${r.id}:${item.printingId}`)??0):0;const soldQuantity=Number(soldByPrinting.get(item.printingId)?.quantity)||0;const storedLabelStyle=(item as typeof item&{slabLabelStyle?:unknown}).slabLabelStyle;return {...item,...(item.productType==='GRADED'?{slabLabelStyle:slabLabelStyles.get(item.instanceId??'')??(storedLabelStyle==='clear'||storedLabelStyle==='standard'?storedLabelStyle:undefined)}:{}),generalProduct:item.generalProduct??generalProducts.get(item.printingId),quantity:item.quantity+soldQuantity,availableQuantity:Math.max(0,item.quantity-held),heldQuantity:held,soldQuantity,condition:item.productType==='GRADED'?'':item.condition||r.condition,unitAmount:Number.isSafeInteger(item.unitAmount)&&Number(item.unitAmount)>0?Number(item.unitAmount):fallbackUnitAmount,photoUrls:item.photoIds?.map(photoId=>`/api/market/product-photos/${photoId}`),card:bundleCards.get(item.printingId)}}),...(r.status==='SOLD'?listingSoldRows.map(item=>({printingId:item.printingId,quantity:Number(item.quantity)||1,availableQuantity:0,heldQuantity:0,soldQuantity:Number(item.quantity)||1,sold:true,condition:item.condition||r.condition,unitAmount:Number(item.unitAmount)||fallbackUnitAmount,card:bundleCards.get(item.printingId)})):[])];
    const availableCount=items.reduce((sum,item)=>sum+item.availableQuantity,0);
    const availableAmount=items.reduce((sum,item)=>sum+item.availableQuantity*item.unitAmount,0);
    const storedAmount=r.amount>0?r.amount:items.reduce((sum,item)=>sum+item.quantity*item.unitAmount,0);
    let methods:string[]=[];
    if(r.shippingOriginLabel){try{const parsed=JSON.parse(r.shippingOriginLabel);if(Array.isArray(parsed.methods))methods=parsed.methods.filter((value:unknown):value is string=>typeof value==='string')}catch{}}
    const couriers=new Set(enabledShippingCouriers(methods));

    return {
      id: r.id,
      printingId: r.printingId,
      title: r.title,
      amount: r.type==='WTS'&&availableCount>0&&availableCount<itemQuantity&&!(viewerId&&r.sellerId===viewerId)?availableAmount:storedAmount,
      currency: r.currency,
      tradeScope: (r.tradeScope==='GLOBAL_ONLY'||r.tradeScope==='BOTH'?r.tradeScope:'ID_ONLY') as 'ID_ONLY'|'GLOBAL_ONLY'|'BOTH',
      intlShippingFee: r.intlShippingFee!==null&&r.intlShippingFee!==undefined?Number(r.intlShippingFee):null,
      intlShippingNote: r.intlShippingNote??null,
      quantity: r.type==='WTS'&&!(viewerId&&r.sellerId===viewerId)?availableCount:r.quantity,
      condition: r.condition,
      type: r.type,
      status:r.status,
      negotiable: r.negotiable !== 0,
      sellerCoversBuyerFee: Boolean(r.sellerCoversBuyerFee),
      city: r.city,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      seller: r.seller,
      sellerUsername:r.sellerUsername??undefined,
      isOwner: Boolean(viewerId&&r.sellerId===viewerId),
      language: r.cardLanguage ?? (items.some(item=>'productType' in item&&item.productType==='GENERAL')?'':'EN'),
      card:sealedDisplayCard(r.printingId)??card,
      items,
      shippingOptionCount:couriers.size,
      shippingCouriers:[...couriers],
      boostedUntil:boostMap.get(r.id)??null,
      ...(r.type==='WTA'&&auctionSlots.has(r.id)?{auction:auctionSlots.get(r.id)![0],auctions:auctionSlots.get(r.id)}:{}),
    } satisfies Listing;
  });
  if(!listingIds?.length){
    mapped.sort((a,b)=>Number(Boolean(b.boostedUntil))-Number(Boolean(a.boostedUntil)));
  }
  return mapped;
}
