/* eslint-disable react-hooks/set-state-in-effect */
'use client';
import {useRouteLocale} from '@/components/locale-provider';
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import Link from '@/components/ui/localized-link';
import {GAME_LOGOS} from './brand-assets';
import {SaveListingButton,WishlistButton} from './market-saved';
import {useSearchParams} from 'next/navigation';
import {useLocalizedRouter as useRouter} from '@/lib/use-localized-router';
import {
  ArrowLeftIcon as ArrowLeft,
  ArrowRightIcon as ArrowRight,
  ArrowsDownUpIcon as ArrowsDownUp,
  CheckIcon as Check,
  CardsIcon as Cards,
  CardsIcon as VaultIcon,
  CaretDownIcon as ChevronDown,
  GavelIcon as Gavel,
  GlobeIcon as Globe,
  HandshakeIcon as Handshake,
  ListIcon as List,
  MapPinIcon as MapPin,
  MinusIcon as Minus,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  SquaresFourIcon as Grid,
  UserIcon as UserRound,
  ClipboardTextIcon as ClipboardText,
  DotsThreeIcon as MoreActions,
  ArrowSquareOutIcon as OpenDetails,
  ShoppingCartIcon as Cart,
  SlidersHorizontalIcon as SlidersHorizontal,
  StorefrontIcon as Store,
  TrashIcon as Trash,
  TranslateIcon as Translate,
  UploadSimpleIcon as UploadSimple,
  WalletIcon as WalletCards,
  XIcon as X,
} from '@phosphor-icons/react';
import {toast} from 'sonner';
import {Card,cardFor,cards,printings} from '@/packages/card-data/catalog';
import {displayCardName} from './card-name';
import {printingLabel} from './card-printing-selector';
import {pokemonRarityLabel} from '@/lib/pokemon-rarity';
import {parsePokemonSearchQuery,resolvePokemonSearchRarities} from '@/lib/pokemon-search';
import {matchesSearchText,tokenizeSearchTerms} from '@/lib/card-search';
import {pokemonLocalCardNumber} from '@/lib/pokemon-set-aliases';
import {pokemonPublicNumber,pokemonPublicReference} from '@/lib/pokemon-public-reference';
import {CollectionItem,GRADING_PROVIDERS,Listing,formatMoney} from '@/packages/domain';
import {convertMoney,tradeScopeBadgeLabel,tradeScopeLabel,type MarketCurrency,type TradeScope} from '@/lib/market/global';
import {api,useAccount,type AccountState} from '@/lib/client';
import {loadMarketActivityCounts} from '@/lib/market/activity-client';
import {CardArt} from './card-art';
import {CardPreviewModal} from './card-preview-modal';
import {CardLoadingSkeleton} from './card-loading-skeleton';
import {CardScanButton,type CardScanCandidate} from './card-scan-button';
import {FeedbackLaunchButton} from './feedback-launch';
import {CardMarketPanel} from './card-market-panel';
import {MultiFilter,Picker} from './catalog';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {EnergySymbol,energyTypeFromName} from './pokemon-card-text';
import {CollectionForm} from './collection-form';
import {AddEditItemModal} from './vault/modals/add-edit-item-modal';
import {MarketTimestamp} from './market-timestamp';
import {calculateBuyerServiceFee,calculateSellerServiceFee,LISTING_POLICIES} from '@/lib/market/policy';
import {ShippingCouriers} from './market-listing-items';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {MarketPriceMode} from './market-price-mode';
import {ShareButton} from './share';
import {BulkListingModal} from './vault/modals/bulk-listing-modal';
import {matchesSealedProductQuery,normalizeSealedProductQuery,sealedProductById,sealedProductDisplayName,sealedProductPublicCode,sealedProductLanguage,sealedProducts,sealedProductKinds,type SealedProduct} from '@/lib/market/sealed-products';
import {generalMarketCategories,generalMarketCategoryLabel,type GeneralMarketCategory} from '@/lib/market/general-products';
import {MarketSealedComposer,type BundleProductInput} from './market-sealed-composer';
import {Slider} from '@/components/ui/slider';
import {MarketQuickPanel} from './market-quick-panel';
import {IdrInput} from '@/components/ui/idr-input';
import {MarketStoreNav} from './market-store-nav';
import {MarketPartnerDialog} from './market-partner-dialog';
import {enrichCollectionItem,groupVaultStacks} from './vault/vault-utils';
import {VaultSlabCase} from './vault/views/vault-slot-slab-plate';
import type {EnrichedCollectionItem} from './vault/types';
import {isPlayableSet} from '@/packages/domain/release-availability';
import {uniquePrintingIds,matchingPrintingCopies,selectedPrintingCopy} from '@/lib/market/printing-selection';
import {marketListingPath} from '@/lib/market/listing-url';
import {listingLimitMessage,listingLimitViolation} from '@/lib/market/listing-limits';
import {useMarketListingLimits} from '@/lib/market/use-listing-limits';
import {versionedCardCatalogUrl} from '@/lib/card-catalog-cache';
import '@/app/market-account.css';
type MarketBenchmark={amount:number;currency:string;url:string|null;observedAt:string;confidence:string;normalizedAmount:number|null;normalizedCurrency:string|null};
type CardPrintingItem={id:string;language:string;variant:string|null;printing_code:string|null;card_image_url:string|null;rarity?:string|null;set_code?:string;source_payload?:PokemonMarketCard['source_payload'];tcg_card_assets?:Array<{kind:string;object_key:string}>};
type MarketCard=Card&{availablePrintings?:CardPrintingItem[];gameSlug?:'one-piece'|'pokemon';pokemonTypes?:string[];pokemonCategory?:string;pokemonSetName?:string;pokemonIllustrator?:string;pokemonSourcePayload?:PokemonMarketCard['source_payload']};
export type MarketGameScope='one-piece'|'pokemon'|'all';
export function MarketGameMark({gameSlug,compact=false}:{gameSlug:MarketGameScope;compact?:boolean}){
  return <span className={`market-game-mark${compact?' market-game-mark-compact':''}`} aria-hidden="true">
    {(gameSlug==='one-piece'||gameSlug==='all')&&<span className="market-game-logo-pad game-mode-one-piece"><img className="market-game-mark-one-piece" src={GAME_LOGOS['one-piece']} alt="One Piece"/></span>}
    {(gameSlug==='pokemon'||gameSlug==='all')&&<span className="market-game-logo-pad game-mode-pokemon"><img className="market-game-mark-pokemon" src={GAME_LOGOS.pokemon} alt="Pokémon"/></span>}
  </span>;
}
type MarketScopeOption={value:string;label:string};
function MarketScopePicker({label,logo,active,selected,options,onToggleScope,onToggleOption,onClear,locale}:{label:string;logo?:string;active:boolean;selected:string[];options:MarketScopeOption[];onToggleScope:()=>void;onToggleOption:(value:string)=>void;onClear:()=>void;locale:'EN'|'ID'}){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const filtered=options.filter(option=>`${option.label} ${option.value}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={`market-scope-picker${active?' is-active':''}`}>
    <button type="button" className="market-scope-toggle" aria-label={label} aria-pressed={active} onClick={onToggleScope}>
      {logo?<span className={`market-scope-logo${label==='One Piece'?' is-one-piece':''}`}><img src={logo} alt=""/></span>:<span className="market-scope-label">{label}</span>}
    </button>
    <Popover open={open} onOpenChange={next=>{setOpen(next);if(!next)setQuery('')}}>
      <PopoverTrigger asChild><button type="button" className="market-scope-menu-toggle" aria-label={locale==='ID'?`Buka filter ${label}`:`Open ${label} filters`}><ChevronDown size={14} aria-hidden="true"/></button></PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} collisionPadding={10} className="market-scope-popover">
        <strong className="market-scope-menu-title">{locale==='ID'?`Item ${label}`:`${label} items`}</strong>
        <label className="market-scope-search"><Search size={14}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder={locale==='ID'?'Cari item':'Search items'} aria-label={locale==='ID'?`Cari ${label}`:`Search ${label}`}/></label>
        <div className="market-scope-options" role="group" aria-label={locale==='ID'?`Filter ${label}`:`Filter ${label}`}>
          <button type="button" role="checkbox" aria-checked={selected.length===0} onClick={onClear}><span className={`market-scope-check${selected.length===0?' is-checked':''}`}>{selected.length===0&&<Check size={13}/>}</span><span>{locale==='ID'?'Semua item':'All items'}</span></button>
          {filtered.map(option=><button type="button" role="checkbox" aria-checked={selected.includes(option.value)} key={option.value} onClick={()=>onToggleOption(option.value)}><span className={`market-scope-check${selected.includes(option.value)?' is-checked':''}`}>{selected.includes(option.value)&&<Check size={13}/>}</span><span>{option.label}</span></button>)}
          {!filtered.length&&<p className="market-scope-empty">{locale==='ID'?'Tidak ada hasil':'No matches'}</p>}
        </div>
      </PopoverContent>
    </Popover>
  </div>;
}
type SearchIdentity={id:string;code:string;name:string;color:string;card_type:Card['type'];cost:number;power:number;effect_text:string;tcg_card_printings?:Array<{id:string;card_image_url:string|null;rarity:string|null;set_code:string;language:string;variant:string|null;printing_code:string|null;tcg_card_assets?:Array<{kind:string;object_key:string}>}>};
type PokemonMarketCard={id:string;rarity?:string|null;variant:string;set_code:string;set_name:string;printing_code:string;language:string;card_image_url?:string|null;source_payload?:{illustrator?:string;category?:string;types?:string[];rarity?:string;localId?:string;collectorNumber?:string;set?:{name?:string;cardCount?:{official?:number;total?:number}};[key:string]:unknown};tcg_card_identities?:{code:string;name:string;color:string;card_type:string;cost:number;power:number;effect_text:string}};
type PokemonMarketSet={code:string;name:string;series?:string;releaseYear?:number;productImageUrl?:string};
type PokemonMarketFacets={rarities?:string[];illustrators?:string[];types?:string[];categories?:string[];stages?:string[]};
type PokemonSearchOptions={language:string;sets:string[];types:string[];rarities:string[];rarityOptions?:string[];categories:string[];stages:string[];illustrators:string[];hpMin:string;hpMax:string};
type CardSearchFilters={nameTerms:string[];code:string|null;setCode:string|null;cardType:string|null;rarities:string[];color:string|null;cost:number|null};
type ListingBundleCard={
  id:string;
  card:Card;
  printing:CardPrintingItem;
  instanceId?:string;
  photoIds?:string[];
  quantity:number;
  condition:string;
  productType:'RAW'|'GRADED';
  gradingCompany?:string;
  grade?:string;
  certification?:string;
  slabLabelStyle?:'clear'|'standard';
  unitAmount:number;
  availableQuantity:number;
  auction?:{
    startingBid:number;
    buyNowPrice:number|null;
    minIncrement:number;
    durationMode:'ROLLING_24H'|'ROLLING_48H'|'FIXED';
    fixedMode:'preset'|'custom';
    fixedHours:string;
    fixedEndsAt:string;
  };
};
type ListingBundleProduct=BundleProductInput&{id:string};
type PublishedShare={id:string;type?:'WTS'|'WTB'|'WTA';title:string;price:number;cards:ListingBundleCard[];productUnits?:number;seller?:string;city?:string;expiresAt?:string;timeZone?:string};
function PokemonMarketType({card}:{card:MarketCard}){
  if(card.pokemonCategory==='Energy'){
    const type=energyTypeFromName(card.name);
    return type?<EnergySymbol type={type}/>:<span>Energy</span>;
  }
  return <span>{card.pokemonTypes?.join(' / ')||card.pokemonCategory||card.type}</span>;
}
function MarketLookupCardThumb({card,gameSlug,onOpen}:{card:MarketCard;gameSlug:'one-piece'|'pokemon';onOpen:(card:MarketCard,origin:DOMRect)=>void}){
  const [missing,setMissing]=useState(false);
  return <div className="market-card-lookup-art-wrap"><button type="button" className="market-card-lookup-art" aria-label={`View ${card.name} details`} onClick={event=>onOpen(card,event.currentTarget.getBoundingClientRect())}><CardArt card={card} small onImageMissing={()=>setMissing(true)} onImageLoaded={()=>setMissing(false)}/></button>{gameSlug==='pokemon'&&missing&&<FeedbackLaunchButton className="market-lookup-missing-image" request={{initialCategory:'missing-printing',cardCode:card.code,printingId:card.id}} title="Report this missing card image">Report</FeedbackLaunchButton>}</div>;
}
function addFeedListingToCart(listing:Listing,printingId:string,locale:'EN'|'ID'){
  const cartKey='vivreplay-market-cart-v1';
  let cart:{lines:{listingId:string;listingTitle:string;items:{printingId:string;quantity:number}[]}[]}={lines:[]};
  try{const saved=JSON.parse(window.localStorage.getItem(cartKey)||'null');if(saved&&Array.isArray(saved.lines))cart={lines:saved.lines.filter((line:{listingId?:unknown;items?:unknown})=>typeof line.listingId==='string'&&Array.isArray(line.items)).map((line:{listingId:string;listingTitle?:string;items:{printingId:string;quantity:number}[]})=>({listingId:line.listingId,listingTitle:line.listingTitle??'',items:line.items.filter(item=>typeof item.printingId==='string'&&Number.isInteger(item.quantity)&&item.quantity>0).map(item=>({printingId:item.printingId,quantity:item.quantity}))}))};}catch{}
  if(cart.lines.some(line=>line.listingId===listing.id&&line.items.some(item=>item.printingId===printingId)))return false;
  // Keep listings from every seller in the cart; checkout chooses one seller at a time.
  if(!cart.lines.some(line=>line.listingId===listing.id)&&cart.lines.length>=10){toast.error(locale==='ID'?'Keranjang dapat berisi hingga 10 listing.':'A cart can hold up to 10 listings.');return;}
  const line=cart.lines.find(item=>item.listingId===listing.id);
  if(line){const existing=line.items.find(item=>item.printingId===printingId);if(existing)return false;line.items.push({printingId,quantity:1});}
  else cart.lines.push({listingId:listing.id,listingTitle:listing.title,items:[{printingId,quantity:1}]});
  window.localStorage.setItem(cartKey,JSON.stringify(cart));window.dispatchEvent(new Event('vivreplay:market-cart-updated'));
  toast.success(locale==='ID'?'1 kartu ditambahkan':'Added 1 card',{action:{label:locale==='ID'?'Lihat keranjang':'View cart',onClick:()=>window.dispatchEvent(new Event('vivreplay:open-market-cart'))}});
  return true;
}
function MarketFeedCartButton({listing,printingId,locale}:{listing:Listing;printingId:string;locale:'EN'|'ID'}){
  const [inCart,setInCart]=useState(false);
  useEffect(()=>{
    const sync=()=>{try{const cart=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'null');setInCart(Boolean(cart?.lines?.some((line:{listingId:string;items:{printingId:string}[]})=>line.listingId===listing.id&&line.items.some(item=>item.printingId===printingId))))}catch{setInCart(false)}};
    sync();window.addEventListener('vivreplay:market-cart-updated',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('vivreplay:market-cart-updated',sync);window.removeEventListener('storage',sync)};
  },[listing.id,printingId]);
  const label=locale==='ID'?(inCart?'Sudah di keranjang':'Tambahkan 1 kartu ke keranjang'):(inCart?'In cart, View cart':'Add 1 card to cart');
  return <button type="button" className={`button secondary is-icon-only market-icon-action market-feed-add-cart${inCart?' is-in-cart':''}`} title={label} aria-label={label} aria-pressed={inCart} onClick={event=>{event.preventDefault();event.stopPropagation();if(inCart){window.dispatchEvent(new Event('vivreplay:open-market-cart'));return;}addFeedListingToCart(listing,printingId,locale)}}>{inCart?<Check size={17}/>:<Cart size={17}/>}</button>;
}
function printingToCard(baseCard:MarketCard,p:CardPrintingItem):MarketCard{
  return {
    ...baseCard,
    id:p.id,
    setCode:p.set_code??baseCard.setCode,
    language:p.language,
    printingCode:p.printing_code??baseCard.code,
    variant:p.variant??undefined,
    rarity:baseCard.gameSlug==='pokemon'?pokemonRarityLabel(p.rarity??baseCard.rarity,p.language):(p.rarity??baseCard.rarity),
    imageUrl:p.card_image_url??baseCard.imageUrl,
    assetPath:p.tcg_card_assets?.find(asset=>asset.kind==='small')?.object_key??baseCard.assetPath,
    imageSource:'external',
  };
}
function uniqueCardPrintings(items:CardPrintingItem[]):CardPrintingItem[]{
  return uniquePrintingIds(items);
}
function marketRarity(card:Card|undefined,language?:string){
  if(!card)return '';
  return (card as MarketCard).gameSlug==='pokemon'?pokemonRarityLabel(card.rarity,language??card.language):card.rarity;
}
function marketCardIdentity(card:Card){
  return `${(card as MarketCard).gameSlug??'one-piece'}:${card.code}`;
}
function marketListingLimit(items:ListingBundleCard[],limits:ReturnType<typeof useMarketListingLimits>){
  const identities=new Map(items.map(item=>[item.printing.id,marketCardIdentity(item.card)]));
  return listingLimitViolation(items.map(item=>({printingId:item.printing.id,quantity:item.quantity})),identities,limits);
}
function searchedCard(identity:SearchIdentity,gameSlug:'one-piece'|'pokemon'='one-piece'):MarketCard|undefined {
  const printingsList=(identity.tcg_card_printings??[]).filter(item=>(item.card_image_url||item.tcg_card_assets?.some(asset=>asset.kind==='small'&&asset.object_key))&&(gameSlug==='pokemon'||isPlayableSet(item.set_code)));
  const sorted=[...printingsList].sort((a,b)=>Number(a.language!=='EN')-Number(b.language!=='EN')+Number((a.variant??'').toLowerCase().includes('parallel'))-Number((b.variant??'').toLowerCase().includes('parallel')));
  const printing=sorted[0];
  if(!printing)return undefined;
  const canonical=cards.find(card=>card.code===identity.code);
  const image={imageUrl:printing.card_image_url??undefined,imageSource:'external' as const,setCode:printing.set_code,language:printing.language,printingCode:printing.printing_code??identity.code,variant:printing.variant??undefined,assetPath:printing.tcg_card_assets?.find(asset=>asset.kind==='small')?.object_key};
  const rawRarity=printing.rarity??'';
  const rarity=gameSlug==='pokemon'?pokemonRarityLabel(rawRarity,printing.language):rawRarity;
  const baseCard=canonical?{...canonical,...image,rarity}:{id:printing.id,code:identity.code,name:displayCardName(identity.name,identity.code),color:identity.color,type:identity.card_type,cost:identity.cost,power:identity.power,rarity,art:0,effect:identity.effect_text,...image};
  return {...baseCard,id:printing.id,gameSlug,availablePrintings:printingsList.map(item=>({id:item.id,language:item.language,variant:item.variant,printing_code:item.printing_code,card_image_url:item.card_image_url,rarity:item.rarity,set_code:item.set_code,tcg_card_assets:item.tcg_card_assets}))};
}
function parseCardSearch(value:string):CardSearchFilters{
  const words=value.trim().split(/\s+/).filter(Boolean);const removed=new Set<number>();let code:string|null=null,setCode:string|null=null,cardType:string|null=null,color:string|null=null,cost:number|null=null;const rarities:string[]=[];
  const codePattern=/^(OP|EB|ST|PRB|DON|P)[- ]?0*\d{1,3}-\d{1,3}$/i;const setPattern=/^(OP|EB|ST|PRB|DON|P)[- ]?0*\d{1,3}$/i;
  words.forEach((word,index)=>{const cleaned=word.replace(/[.,]/g,'');if(codePattern.test(cleaned)){code=cleaned.toUpperCase().replace(/\s+/g,'').replace(/^(OP|EB|ST|PRB|DON|P)-?(\d)/,'$1$2');removed.add(index);const match=code.match(/^(OP|EB|ST|PRB|DON|P)0*(\d{1,3})-/);if(match)setCode=`${match[1]}${match[2]}`;}});
  words.forEach((word,index)=>{if(removed.has(index))return;const cleaned=word.replace(/[.,]/g,'');if(setPattern.test(cleaned)){const match=cleaned.toUpperCase().match(/^(OP|EB|ST|PRB|DON|P)[- ]?0*(\d{1,3})$/);if(match)setCode=`${match[1]}${match[2]}`;removed.add(index);}});
  const typeAliases=new Map([['leader','Leader'],['leaders','Leader'],['character','Character'],['characters','Character'],['event','Event'],['events','Event'],['stage','Stage'],['stages','Stage'],['don','DON!!'],['don!!','DON!!']]);
  const rarityAliases=new Set(['C','UC','R','SR','SEC','PSEC','SP','L','TR','DON']);
  const colorAliases=new Map([['red','Red'],['blue','Blue'],['green','Green'],['purple','Purple'],['black','Black'],['yellow','Yellow']]);
  words.forEach((word,index)=>{if(removed.has(index))return;const lower=word.toLowerCase();const upper=word.toUpperCase();
    const costCompact=lower.match(/^(\d{1,2})c$/);if(costCompact){cost=Number(costCompact[1]);removed.add(index);return;}
    if(/^\d{1,2}$/.test(word)&&words[index+1]?.toLowerCase()==='cost'){cost=Number(word);removed.add(index);removed.add(index+1);return;}
    if(lower==='cost'&&/^\d{1,2}$/.test(words[index+1]??'')){cost=Number(words[index+1]);removed.add(index);removed.add(index+1);return;}
    if(typeAliases.has(lower)){cardType=typeAliases.get(lower)??null;removed.add(index);return;}
    if(colorAliases.has(lower)){color=colorAliases.get(lower)??null;removed.add(index);return;}
    if(rarityAliases.has(upper)&&(upper.length>1||word===upper)){rarities.push(upper);removed.add(index);}
  });
  const nameTerms=words.filter((_,index)=>!removed.has(index)).flatMap(tokenizeSearchTerms);
  return {nameTerms,code,setCode,cardType,rarities:[...new Set(rarities)],color,cost};
}
function matchesCardSearch(card:Card,filters:CardSearchFilters){
  const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');const name=normalize(card.name),code=normalize(card.code),full=`${name} ${code}`;
  return (!filters.code||code===normalize(filters.code))&&(!filters.setCode||normalize(card.setCode??'').startsWith(normalize(filters.setCode))||code.startsWith(normalize(filters.setCode)))&&(!filters.cardType||card.type.toLowerCase()===filters.cardType.toLowerCase())&&(!filters.rarities.length||filters.rarities.includes(card.rarity.toUpperCase()))&&(!filters.color||card.color.toLowerCase().includes(filters.color.toLowerCase()))&&(filters.cost===null||card.cost===filters.cost)&&filters.nameTerms.every(term=>full.includes(term));
}
async function searchMarketCards(value:string,limit:number,gameSlug:'one-piece'|'pokemon'|'all'='one-piece',pokemonOptions?:PokemonSearchOptions):Promise<MarketCard[]>{
  if(gameSlug==='all'){
    const [onePiece,pokemon]=await Promise.all([
      searchMarketCards(value,limit,'one-piece'),
      searchMarketCards(value,limit,'pokemon',{language:pokemonOptions?.language??'EN',sets:[],types:[],rarities:[],rarityOptions:pokemonOptions?.rarityOptions,categories:[],stages:[],illustrators:[],hpMin:'',hpMax:''}),
    ]);
    return [...onePiece,...pokemon].slice(0,limit*2);
  }
  if(gameSlug==='pokemon'){
    const parsedSearch=parsePokemonSearchQuery(value);
    const params=new URLSearchParams({game:'pokemon',language:pokemonOptions?.language??'EN',limit:'500'});
    if(parsedSearch.query)params.set('q',parsedSearch.query);
    const inferred=resolvePokemonSearchRarities(parsedSearch.rarityLabels,pokemonOptions?.rarityOptions??[],pokemonOptions?.language??'EN');
    pokemonOptions?.sets.forEach(item=>params.append('set',item));pokemonOptions?.types.forEach(item=>params.append('type',item));[...new Set([...(pokemonOptions?.rarities??[]),...inferred])].forEach(item=>params.append('rarity',item));pokemonOptions?.categories.forEach(item=>params.append('category',item));pokemonOptions?.stages.forEach(item=>params.append('stage',item));pokemonOptions?.illustrators.forEach(item=>params.append('illustrator',item));
    if(pokemonOptions?.hpMin)params.set('minHp',pokemonOptions.hpMin);if(pokemonOptions?.hpMax)params.set('maxHp',pokemonOptions.hpMax);
    const response=await fetch(versionedCardCatalogUrl(`/api/cards/catalog?${params}`),{cache:'no-store'});
    if(!response.ok)throw new Error('Card catalog is unavailable.');
    const payload=await response.json() as {cards?:PokemonMarketCard[]};
    const grouped=new Map<string,MarketCard>();
    for(const item of payload.cards??[]){
      const identity=item.tcg_card_identities;
      if(!identity)continue;
      const code=identity.code;
      const printing:CardPrintingItem={id:item.id,language:item.language,variant:item.variant,printing_code:item.printing_code,card_image_url:item.card_image_url??null,rarity:item.rarity,set_code:item.set_code,source_payload:item.source_payload,tcg_card_assets:[]};
      const current=grouped.get(code);
      if(current){current.availablePrintings=[...(current.availablePrintings??[]),printing];continue;}
      const rarity=pokemonRarityLabel(item.rarity??item.source_payload?.rarity,item.language);
      grouped.set(code,{id:item.id,code,name:displayCardName(identity.name,code),color:identity.color||'Colorless',type:(identity.card_type||item.source_payload?.category||'Pokémon') as Card['type'],cost:identity.cost??0,power:identity.power??0,rarity,art:0,effect:identity.effect_text??'',imageUrl:item.card_image_url??undefined,imageSource:'external',setCode:item.set_code,language:item.language,printingCode:item.printing_code,localCardNumber:pokemonLocalCardNumber(item.source_payload,item.printing_code),variant:item.variant,gameSlug:'pokemon',pokemonTypes:item.source_payload?.types??[],pokemonCategory:item.source_payload?.category,pokemonSetName:item.source_payload?.set?.name??item.set_name,pokemonIllustrator:item.source_payload?.illustrator,pokemonSourcePayload:item.source_payload,availablePrintings:[printing]});
    }
    return [...grouped.values()].slice(0,limit);
  }
  const response=await fetch(versionedCardCatalogUrl(`/api/cards/identities?game=${gameSlug}&q=${encodeURIComponent(value)}`),{cache:'no-store'});
  if(!response.ok)throw new Error('Card catalog is unavailable.');
  const payload=await response.json() as {cards?:Array<{id:string;code:string;name:string;color:string;card_type:Card['type'];cost:number;power:number;effect_text:string}>};
  const identities=(payload.cards??[]).slice(0,limit);
  return (await Promise.all(identities.map(async identity=>{
    const detailResponse=await fetch(`/api/cards/${encodeURIComponent(identity.code)}?game=${gameSlug}`,{cache:'force-cache'});
    if(!detailResponse.ok)return undefined;
    const detail=await detailResponse.json() as {printings?:Array<{id:string;language:string;variant:string|null;rarity:string|null;set_code:string|null;printing_code:string|null;card_image_url:string|null;tcg_card_assets?:Array<{kind:string;object_key:string}>}>};
    return searchedCard({...identity,tcg_card_printings:(detail.printings??[]).map(item=>({...item,set_code:item.set_code??'',card_image_url:item.card_image_url}))},gameSlug);
  }))).filter((card):card is MarketCard=>Boolean(card)).slice(0,limit);
}
function WishlistCardPicker({items,gameSlug,value,onChange,onSelect,locale}:{items:Array<{printingId:string;card?:{name:string;code:string;language:string;variant:string;rarity:string;setCode:string;printingCode?:string;imageUrl:string|null;gameSlug?:'one-piece'|'pokemon'}|null}>;gameSlug:'one-piece'|'pokemon'|'all';value:string;onChange:(value:string)=>void;onSelect:(card:MarketCard)=>void;locale:'EN'|'ID'}){
  const cards=items.flatMap(item=>{
    const saved=item.card;
    const actualGame=saved?.gameSlug??((cardFor(item.printingId) as MarketCard|undefined)?.gameSlug??(/^PK-/i.test(saved?.code??'')?'pokemon':'one-piece'));
    if(!saved||(gameSlug!=='all'&&actualGame!==gameSlug))return [];
    const card:MarketCard={id:item.printingId,code:saved.code,name:saved.name,color:'Colorless',type:(actualGame==='pokemon'?'Pokémon':'Character') as Card['type'],cost:0,power:0,rarity:saved.rarity,art:0,effect:'',imageUrl:saved.imageUrl??undefined,imageSource:'external',setCode:saved.setCode,language:saved.language,printingCode:saved.printingCode??saved.code,variant:saved.variant,gameSlug:actualGame,availablePrintings:[{id:item.printingId,language:saved.language,variant:saved.variant,printing_code:saved.printingCode??saved.code,card_image_url:saved.imageUrl,rarity:saved.rarity,set_code:saved.setCode}]};
    return [card];
  }).filter(card=>matchesSearchText([card.name,card.code,card.printingCode,card.setCode],value));
  return <div className="market-wishlist-picker"><label className="market-vault-picker-search"><Search size={16}/><input value={value} onChange={event=>onChange(event.target.value)} placeholder={locale==='ID'?'Cari di Wishlist':'Search your Wishlist'} aria-label={locale==='ID'?'Cari kartu di Wishlist':'Search cards in your Wishlist'}/>{value&&<button type="button" onClick={()=>onChange('')} aria-label={locale==='ID'?'Hapus pencarian':'Clear search'}><X size={14}/></button>}</label><div className="market-sell-search-results market-wishlist-card-picker">{cards.length?cards.map(card=><div key={`${card.gameSlug}:${card.id}`} className="market-sell-card-result"><div className="market-sell-card-thumb"><CardArt card={card} small/></div><div className="market-sell-card-meta"><strong>{card.name}</strong><div className="market-sell-card-sub">{gameSlug==='all'&&<span className="market-sell-game-badge"><span className="sr-only">{card.gameSlug==='pokemon'?'Pokémon':'One Piece'}</span><MarketGameMark gameSlug={card.gameSlug??'one-piece'} compact/></span>}<span className="market-sell-code">{card.printingCode}</span><span>{card.language}</span>{card.setCode&&<span>{card.setCode}</span>}</div></div><div className="market-sell-card-actions"><button type="button" className="market-sell-card-select-btn" onClick={()=>onSelect(card)}><span>{locale==='ID'?'Pilih kartu':'Choose card'}</span><ArrowRight size={14}/></button></div></div>):<div className="market-sell-search-empty"><p>{value.trim()?locale==='ID'?'Tidak ada kartu wishlist yang cocok.':'No saved cards match this search.':locale==='ID'?'Belum ada kartu untuk game ini di wishlist.':'No saved cards for this game yet.'}</p></div>}</div></div>;
}

function CardSearch({value,onChange,onSelect,onAddToVault,locale='EN',wanted=false,gameSlug='one-piece'}:{value:string;onChange:(value:string)=>void;onSelect:(card:MarketCard)=>void;onAddToVault:(card:MarketCard)=>void;locale?:'EN'|'ID';wanted?:boolean;gameSlug?:'one-piece'|'pokemon'|'all'}) {
  const [results,setResults]=useState<MarketCard[]>([]);
  const [loading,setLoading]=useState(false);
  const [pokemonLanguage,setPokemonLanguage]=useState<'EN'|'ID'|'JP'>('EN');
  const [pokemonSets,setPokemonSets]=useState<PokemonMarketSet[]>([]);
  const [pokemonFacets,setPokemonFacets]=useState<PokemonMarketFacets>({});
  const [setFilters,setSetFilters]=useState<string[]>([]);const [typeFilters,setTypeFilters]=useState<string[]>([]);const [rarityFilters,setRarityFilters]=useState<string[]>([]);const [categoryFilters,setCategoryFilters]=useState<string[]>([]);const [stageFilters,setStageFilters]=useState<string[]>([]);const [illustratorFilters,setIllustratorFilters]=useState<string[]>([]);const [hpMin,setHpMin]=useState('');const [hpMax,setHpMax]=useState('');const [moreFilters,setMoreFilters]=useState(false);
  const [mobileFiltersOpen,setMobileFiltersOpen]=useState(false);
  const selectScanned=async(candidate:CardScanCandidate)=>{
    const params=new URLSearchParams({game:candidate.game,language:candidate.language,ids:candidate.id});
    const response=await fetch(versionedCardCatalogUrl(`/api/cards/catalog?${params}`));
    if(!response.ok)throw new Error('Card details are unavailable.');
    const payload=await response.json() as {cards?:PokemonMarketCard[]};
    const item=payload.cards?.find(card=>card.id===candidate.id);
    const identity=item?.tcg_card_identities;
    if(!item||!identity)throw new Error('Card details are unavailable.');
    const printing:CardPrintingItem={id:item.id,language:item.language,variant:item.variant,printing_code:item.printing_code,card_image_url:item.card_image_url??null,rarity:item.rarity??null,set_code:item.set_code,tcg_card_assets:[]};
    const card:MarketCard={id:item.id,code:identity.code,name:displayCardName(identity.name,identity.code),color:identity.color||'Colorless',type:(identity.card_type||'Character') as Card['type'],cost:identity.cost??0,power:identity.power??0,rarity:candidate.game==='pokemon'?pokemonRarityLabel(item.rarity??item.source_payload?.rarity,item.language):item.rarity??'',art:0,effect:identity.effect_text??'',imageUrl:item.card_image_url??undefined,imageSource:'external',setCode:item.set_code,language:item.language,printingCode:item.printing_code,localCardNumber:candidate.game==='pokemon'?pokemonLocalCardNumber(item.source_payload,item.printing_code):undefined,variant:item.variant,gameSlug:candidate.game,pokemonTypes:item.source_payload?.types??[],pokemonCategory:item.source_payload?.category,pokemonSetName:item.source_payload?.set?.name??item.set_name,pokemonIllustrator:item.source_payload?.illustrator,availablePrintings:[printing]};
    onChange(card.name);
    onSelect(card);
  };
  const [onePieceFilters,setOnePieceFilters]=useState<{set:string[];type:string[];color:string[];rarity:string[];cost:string[]}>({set:[],type:[],color:[],rarity:[],cost:[]});
  const [onePieceSets,setOnePieceSets]=useState<Array<{code:string;name:string;series?:string;releaseYear?:number}>>([]);
  useEffect(()=>{
    setResults([]);setSetFilters([]);setTypeFilters([]);setRarityFilters([]);setCategoryFilters([]);setStageFilters([]);setIllustratorFilters([]);setHpMin('');setHpMax('');setMoreFilters(false);setMobileFiltersOpen(false);setOnePieceFilters({set:[],type:[],color:[],rarity:[],cost:[]});setPokemonLanguage('EN');
    if(gameSlug!=='pokemon'){setPokemonSets([]);setPokemonFacets({});}
  },[gameSlug]);
  useEffect(()=>{
    if(gameSlug!=='pokemon')return;
    const controller=new AbortController();
    Promise.all([
      fetch(versionedCardCatalogUrl(`/api/cards/sets?game=pokemon&language=${pokemonLanguage}`),{signal:controller.signal}).then(response=>response.ok?response.json() as Promise<{sets?:PokemonMarketSet[]}>:{sets:[]}),
      fetch(versionedCardCatalogUrl(`/api/cards/catalog/facets?game=pokemon&language=${pokemonLanguage}`),{signal:controller.signal}).then(response=>response.ok?response.json() as Promise<PokemonMarketFacets>:{}),
    ]).then(([setData,facets])=>{setPokemonSets(setData.sets??[]);setPokemonFacets(facets)}).catch(()=>{if(!controller.signal.aborted){setPokemonSets([]);setPokemonFacets({})}});
    return()=>controller.abort();
  },[gameSlug,pokemonLanguage]);
  useEffect(()=>{
    if(gameSlug!=='one-piece')return;
    const controller=new AbortController();
    fetch(versionedCardCatalogUrl('/api/cards/sets?game=one-piece&language=EN'),{signal:controller.signal}).then(response=>response.ok?response.json() as Promise<{sets?:Array<{code:string;name:string;series?:string;releaseYear?:number}>}>:{sets:[]}).then(payload=>setOnePieceSets(payload.sets??[])).catch(()=>{if(!controller.signal.aborted)setOnePieceSets([])});
    return()=>controller.abort();
  },[gameSlug]);
  const pokemonOptions=useMemo<PokemonSearchOptions>(()=>({language:pokemonLanguage,sets:setFilters,types:typeFilters,rarities:rarityFilters,rarityOptions:pokemonFacets.rarities??[],categories:categoryFilters,stages:stageFilters,illustrators:illustratorFilters,hpMin,hpMax}),[pokemonLanguage,setFilters,typeFilters,rarityFilters,pokemonFacets.rarities,categoryFilters,stageFilters,illustratorFilters,hpMin,hpMax]);
  useEffect(()=>{
    const term=value.trim();
    if(term.length<2){setResults([]);setLoading(false);return}
    let active=true;
    const timer=window.setTimeout(async()=>{
      setLoading(true);
      const searchTerm=gameSlug==='pokemon'||gameSlug==='all'?term:[term,...onePieceFilters.set,...onePieceFilters.type,...onePieceFilters.color,...onePieceFilters.rarity,...onePieceFilters.cost.map(cost=>`${cost} cost`)].filter(Boolean).join(' ');
      try{const found=await searchMarketCards(searchTerm,7,gameSlug,gameSlug==='pokemon'||gameSlug==='all'?pokemonOptions:undefined);if(active)setResults(found)}catch{if(active)setResults([])}finally{if(active)setLoading(false)}
    },170);
    return()=>{active=false;window.clearTimeout(timer)};
  },[value,gameSlug,pokemonOptions,onePieceFilters]);
  const hasPokemonFilters=Boolean(setFilters.length||typeFilters.length||rarityFilters.length||categoryFilters.length||stageFilters.length||illustratorFilters.length||hpMin||hpMax);
  const onePieceFilterCount=Object.values(onePieceFilters).reduce((total,values)=>total+values.length,0);
  const hasSearchFilters=gameSlug==='pokemon'?hasPokemonFilters:gameSlug==='one-piece'?onePieceFilterCount>0:false;
  const onePieceFilterOptions=useMemo(()=>({
    sets:onePieceSets.map(set=>({value:set.code,label:set.name?`${set.name} (${set.code})`:set.code,group:set.series||(set.releaseYear?String(set.releaseYear):'')})),
    types:['Leader','Character','Event','Stage','DON!!'],
    colors:['Red','Blue','Green','Purple','Black','Yellow'],
    rarities:['C','UC','R','SR','SEC','PSEC','SP','L','TR'],
    costs:Array.from({length:11},(_,index)=>String(index)),
  }),[onePieceSets]);
  const toggleOnePieceFilter=(key:keyof typeof onePieceFilters,value:string)=>setOnePieceFilters(previous=>({...previous,[key]:previous[key].includes(value)?[]:[value]}));
  const clearSearchFilters=()=>{if(gameSlug==='pokemon'){setSetFilters([]);setTypeFilters([]);setRarityFilters([]);setCategoryFilters([]);setStageFilters([]);setIllustratorFilters([]);setHpMin('');setHpMax('');return}setOnePieceFilters({set:[],type:[],color:[],rarity:[],cost:[]})};
  const togglePokemonFilter=(current:string[],setter:(value:string[]|((previous:string[])=>string[]))=>void,value:string)=>setter(previous=>previous.includes(value)?previous.filter(item=>item!==value):[...previous,value]);
  return (
    <div className="market-sell-search-container">
      <div className="market-sell-search-bar">
        <Search size={18} className="market-sell-search-icon"/>
        <input
          autoFocus
          type="text"
          value={value}
          onChange={event=>onChange(event.target.value)}
          placeholder={gameSlug==='pokemon'||gameSlug==='all'?(locale==='ID'?'Cari nama, nomor, set, atau rarity':'Search name, number, set, or rarity (e.g. Keldeo ex SAR)'):(locale==='ID'?'Nama, set, tipe, rarity, atau biaya (mis. OP17 Leader)':'Name, set, type, rarity, or cost (e.g. OP17 Leader)')}
          aria-label={wanted?(locale==='ID'?'Cari kartu yang ingin dibeli':'Search cards you want to buy'):(locale==='ID'?'Cari kartu untuk dijual':'Search cards to sell')}
        />
        <CardScanButton game={gameSlug==='all'?'auto':gameSlug} locale={locale} onSelect={selectScanned}/>
        {value.trim().length>0&&(
          <button
            type="button"
            className="market-sell-search-clear"
            onClick={()=>onChange('')}
            aria-label={locale==='ID'?'Hapus pencarian':'Clear search'}
          >
            <X size={15}/>
          </button>
        )}
      </div>
      {gameSlug==='all'&&<div className="market-listing-search-language"><span>{locale==='ID'?'Bahasa kartu Pokémon':'Pokémon language'}</span><div className="language-switch" role="group" aria-label={locale==='ID'?'Bahasa Pokémon':'Pokémon language'}>{(['EN','ID','JP'] as const).map(item=><button key={item} type="button" aria-pressed={pokemonLanguage===item} onClick={()=>setPokemonLanguage(item)}>{item}</button>)}</div></div>}
      {gameSlug!=='all'&&<div className={`market-pokemon-search-filters market-popup-search-filters ${gameSlug==='pokemon'?'is-pokemon':'is-one-piece'}${mobileFiltersOpen?' mobile-filters-open':''}`}>
        <button type="button" className={`market-mobile-filter-toggle${mobileFiltersOpen?' is-open':''}`} aria-expanded={mobileFiltersOpen} onClick={()=>setMobileFiltersOpen(value=>!value)}><SlidersHorizontal size={15}/><span>{locale==='ID'?'Filter':'Filters'}</span>{hasSearchFilters&&<b>{gameSlug==='pokemon'?Number(setFilters.length>0)+Number(typeFilters.length>0)+Number(rarityFilters.length>0)+Number(categoryFilters.length>0)+Number(stageFilters.length>0)+Number(illustratorFilters.length>0)+Number(Boolean(hpMin||hpMax)):onePieceFilterCount}</b>}<ChevronDown size={15}/></button>
      {gameSlug==='one-piece'&&<div className="market-pokemon-search-filter-row market-one-piece-search-filter-row">
        <MultiFilter portal label="Set" values={onePieceFilterOptions.sets} selected={onePieceFilters.set} onToggle={item=>toggleOnePieceFilter('set',item)} searchPlaceholder={locale==='ID'?'Cari set':'Find a set'}/>
        <MultiFilter portal label={locale==='ID'?'Tipe':'Type'} values={onePieceFilterOptions.types} selected={onePieceFilters.type} onToggle={item=>toggleOnePieceFilter('type',item)} searchPlaceholder={locale==='ID'?'Cari tipe':'Find a type'}/>
        <MultiFilter portal label={locale==='ID'?'Warna':'Colour'} values={onePieceFilterOptions.colors} selected={onePieceFilters.color} onToggle={item=>toggleOnePieceFilter('color',item)} searchPlaceholder={locale==='ID'?'Cari warna':'Find a colour'}/>
        <MultiFilter portal label={locale==='ID'?'Kelangkaan':'Rarity'} values={onePieceFilterOptions.rarities} selected={onePieceFilters.rarity} onToggle={item=>toggleOnePieceFilter('rarity',item)} searchPlaceholder={locale==='ID'?'Cari rarity':'Find a rarity'}/>
        <MultiFilter portal label={locale==='ID'?'Biaya':'Cost'} values={onePieceFilterOptions.costs} selected={onePieceFilters.cost} onToggle={item=>toggleOnePieceFilter('cost',item)}/>
        {hasSearchFilters&&<button type="button" className="market-pokemon-clear-filters" onClick={clearSearchFilters}>{locale==='ID'?'Hapus filter':'Clear filters'}</button>}
      </div>}
      {gameSlug==='pokemon'&&<>
        <div className="market-pokemon-search-filter-row">
          <MultiFilter portal label="Set" values={pokemonSets.map(set=>({value:set.code,label:`${set.name} (${set.code})`,group:set.series||(set.releaseYear?String(set.releaseYear):'Other sets')}))} selected={setFilters} onToggle={item=>togglePokemonFilter(setFilters,setSetFilters,item)} searchPlaceholder={locale==='ID'?'Cari set':'Find a set'}/>
          <MultiFilter portal label={locale==='ID'?'Tipe':'Type'} values={pokemonFacets.types??[]} selected={typeFilters} onToggle={item=>togglePokemonFilter(typeFilters,setTypeFilters,item)} searchPlaceholder={locale==='ID'?'Cari tipe':'Find a type'}/>
          <MultiFilter portal label={locale==='ID'?'Kelangkaan':'Rarity'} values={(pokemonFacets.rarities??[]).map(value=>({value,label:pokemonRarityLabel(value,pokemonLanguage)}))} selected={rarityFilters} onToggle={item=>togglePokemonFilter(rarityFilters,setRarityFilters,item)} searchPlaceholder={locale==='ID'?'Cari rarity':'Find a rarity'}/>
          <MultiFilter portal label={locale==='ID'?'Jenis kartu':'Card type'} values={(pokemonFacets.categories??[]).map(item=>({value:item,label:item}))} selected={categoryFilters} onToggle={item=>togglePokemonFilter(categoryFilters,setCategoryFilters,item)}/>
          <button type="button" className={`market-pokemon-more-filters${moreFilters?' is-open':''}`} aria-expanded={moreFilters} onClick={()=>setMoreFilters(current=>!current)}>{locale==='ID'?'Lainnya':'More'}<span>{stageFilters.length+illustratorFilters.length+(hpMin||hpMax?1:0)||''}</span></button>
          <div className="language-switch market-pokemon-language" aria-label={locale==='ID'?'Bahasa kartu':'Card language'}>{(['EN','ID','JP'] as const).map(item=><button key={item} type="button" aria-pressed={pokemonLanguage===item} onClick={()=>setPokemonLanguage(item)}>{item}</button>)}</div>
          {hasPokemonFilters&&<button type="button" className="market-pokemon-clear-filters" onClick={clearSearchFilters}>{locale==='ID'?'Hapus filter':'Clear filters'}</button>}
        </div>
        {moreFilters&&<div className="market-pokemon-search-filter-row is-advanced">
          <MultiFilter portal label={locale==='ID'?'Tahap':'Stage'} values={pokemonFacets.stages??[]} selected={stageFilters} onToggle={item=>togglePokemonFilter(stageFilters,setStageFilters,item)} searchPlaceholder={locale==='ID'?'Cari tahap':'Find a stage'}/>
          <MultiFilter portal label={locale==='ID'?'Ilustrator':'Illustrator'} values={pokemonFacets.illustrators??[]} selected={illustratorFilters} onToggle={item=>togglePokemonFilter(illustratorFilters,setIllustratorFilters,item)} searchPlaceholder={locale==='ID'?'Cari ilustrator':'Find an illustrator'}/>
          <label className="market-pokemon-hp-range"><span>HP</span><input type="number" min="0" max="999" value={hpMin} onChange={event=>setHpMin(event.target.value)} placeholder={locale==='ID'?'Min':'Min'} aria-label={locale==='ID'?'HP minimum':'Minimum HP'}/><i>–</i><input type="number" min="0" max="999" value={hpMax} onChange={event=>setHpMax(event.target.value)} placeholder={locale==='ID'?'Maks':'Max'} aria-label={locale==='ID'?'HP maksimum':'Maximum HP'}/></label>
        </div>}
      </>}
      </div>}
      <div className="market-sell-search-body">
        {value.trim().length<2?(
          <div className="market-sell-search-empty">
            <Search size={22}/>
            <p>{gameSlug==='pokemon'?(locale==='ID'?'Ketik nama atau nomor kartu Pokémon, lalu gunakan filter set, tipe, dan rarity.':'Type a Pokémon name or card number, then narrow by set, type, or rarity.'):gameSlug==='all'?(locale==='ID'?'Cari kartu One Piece dan Pokémon sekaligus.':'Search One Piece and Pokémon cards together.'):(locale==='ID'?'Ketik nama atau kode kartu (contoh: OP01-001 atau Luffy).':'Type a card name or card number (e.g. OP01-001 or Luffy).')}</p>
          </div>
        ):loading?(
          <div className="market-sell-search-skeleton" role="status" aria-label={locale==='ID'?'Mencari kartu':'Searching cards'}><CardLoadingSkeleton count={3}/></div>
        ):results.length>0?(
          <div className="market-sell-search-results">
            <div className="market-sell-search-count">
              <span>{locale==='ID'?'HASIL PENCARIAN':'SEARCH RESULTS'}</span>
              <small>{results.length} {locale==='ID'?'kartu cocok':(results.length===1?'match':'matches')}</small>
            </div>
            {results.map(card=>{
              const printingsCount=card.availablePrintings?.length||1;
              return (
                <div key={`${card.gameSlug??'one-piece'}:${card.id}`} className="market-sell-card-result">
                  <div className="market-sell-card-thumb">
                  <CardArt card={card} small missingImageAction={card.gameSlug==='pokemon'&&<FeedbackLaunchButton className="pokemon-missing-image-report" request={{initialCategory:'missing-printing',cardCode:card.code,printingId:card.id}} title="Report this missing card image">Report</FeedbackLaunchButton>}/>
                  </div>
                  <div className="market-sell-card-meta">
                    <strong>{card.name}</strong>
                    <div className="market-sell-card-sub">
                      {gameSlug==='all'&&<span className="market-sell-game-badge"><span className="sr-only">{card.gameSlug==='pokemon'?'Pokémon':'One Piece'}</span><MarketGameMark gameSlug={card.gameSlug??'one-piece'} compact/></span>}
                      {card.gameSlug==='pokemon'?<span className={`pokemon-card-meta-row${card.pokemonIllustrator?' has-illustrator':''}`} aria-label={[card.pokemonSetName,card.setCode,card.localCardNumber||card.printingCode,marketRarity(card),card.pokemonIllustrator&&`Illustrator ${card.pokemonIllustrator}`].filter(Boolean).join(' ')}>
                        {card.pokemonSetName&&<small className="pokemon-card-set-name" title={card.pokemonSetName}>{card.pokemonSetName}</small>}
                        {card.setCode&&<small className="pokemon-card-set-badge">{card.setCode.toLowerCase()}</small>}
                        {card.setCode&&(card.localCardNumber||card.printingCode)&&pokemonPublicNumber(card.localCardNumber||card.printingCode)&&<span className="pokemon-card-meta-divider" aria-hidden="true"/>}
                        {pokemonPublicNumber(card.localCardNumber||card.printingCode)&&<small className="pokemon-card-number">{pokemonPublicNumber(card.localCardNumber||card.printingCode)}</small>}
                        {marketRarity(card)&&<small className="pokemon-card-rarity">{marketRarity(card)}</small>}
                        {card.pokemonIllustrator&&<span className="pokemon-card-illustrator-inline"><small>{locale==='ID'?'Ilustrator':'Illustrator'}</small><Link href={`${locale==='ID'?'/id':''}/pokemon/cards?illustrator=${encodeURIComponent(card.pokemonIllustrator)}`}><strong>{card.pokemonIllustrator}</strong></Link></span>}
                      </span>:<><span className="market-sell-code">{card.code}</span><span>{card.type}</span>{marketRarity(card)&&<span className="market-sell-rarity">{marketRarity(card)}</span>}{card.setCode&&<span>{card.setCode}</span>}</>}
                    </div>
                    {printingsCount>1&&(
                      <span className="market-sell-printings-badge">
                        <Grid size={12}/>
                        {printingsCount} {locale==='ID'?'versi cetak':'printings'}
                      </span>
                    )}
                  </div>
                  <div className="market-sell-card-actions">
                    <button type="button" className="market-sell-card-select-btn" onClick={()=>onSelect(card)}>
                      <span>{wanted?(locale==='ID'?'Pilih kartu':'Choose card'):(locale==='ID'?'Pilih':'Select')}</span><ArrowRight size={14}/>
                    </button>
                    {!wanted&&<button type="button" className="market-sell-card-vault-btn" onClick={()=>onAddToVault(card)}>
                      {locale==='ID'?'Tambah ke Vault':'Add to Vault'}
                    </button>}
                  </div>
                </div>
              );
            })}
          </div>
        ):(
          <div className="market-sell-search-empty">
            <p>{locale==='ID'?'Tidak ada kartu yang cocok dengan pencarian tersebut.':'No cards matched that search.'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
function VaultCardPicker({items,onSelect,locale='EN',gameSlug='one-piece'}:{items:CollectionItem[];onSelect:(card:MarketCard,instanceId:string,quantity:number,condition:string)=>void;locale?:'EN'|'ID';gameSlug?:'one-piece'|'pokemon'|'all'}) {
  const [query,setQuery]=useState('');
  const itemGame=(item:CollectionItem)=>{const card=item.card as MarketCard|undefined;return card?.gameSlug??(/^PK-/i.test(card?.code??item.printingId)?'pokemon':'one-piece')};
  const availableItems=items.filter(item=>item.quantity>0&&(gameSlug==='all'||itemGame(item)===gameSlug));
  const filtered=availableItems.filter(item=>{
    const card=(item.card as MarketCard|undefined)??cardFor(item.printingId);
    if(!card)return false;
    const term=query.trim().toLocaleLowerCase();
    return !term||matchesSearchText([card.name,card.code,item.setCode??card.setCode??''],term);
  });
  return (
    <div className="market-vault-picker">
      <label className="market-vault-picker-search"><Search size={16}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder={locale==='ID'?'Cari di Vault':'Search your Vault'} aria-label={locale==='ID'?'Cari kartu di Vault':'Search cards in your Vault'}/>{query&&<button type="button" onClick={()=>setQuery('')} aria-label={locale==='ID'?'Hapus pencarian':'Clear search'}><X size={14}/></button>}</label>
      <div className="market-vault-picker-heading"><strong>{locale==='ID'?'Kartu di Vault':'Available in your Vault'}</strong><span>{filtered.length} {locale==='ID'?'kartu':filtered.length===1?'card':'cards'}</span></div>
      <div className="market-vault-picker-grid">
      {filtered.map(item=>{
        const card=(item.card as MarketCard|undefined)??cardFor(item.printingId);
        if(!card)return null;
        return <MarketVaultPickerCard key={item.id} card={card} item={item} locale={locale} showGame={gameSlug==='all'} onSelect={onSelect}/>;
      })}
      {!filtered.length&&<p className="market-vault-picker-empty">{query.trim()?(locale==='ID'?'Tidak ada kartu yang cocok.':'No cards match this search.'):(availableItems.length===0?(locale==='ID'?'Tidak ada salinan Vault lain yang bisa ditambahkan.':'No more Vault copies are available to add.'):(locale==='ID'?'Tidak ada kartu yang cocok.':'No cards match this search.'))}</p>}
      </div>
    </div>
  );
}
function MarketVaultPickerCard({card,item,locale,showGame,onSelect}:{card:MarketCard;item:CollectionItem;locale:'EN'|'ID';showGame:boolean;onSelect:(card:MarketCard,instanceId:string,quantity:number,condition:string)=>void}){
  const [missing,setMissing]=useState(false);
  const actualGame=card.gameSlug??(/^PK-/i.test(card.code)?'pokemon':'one-piece');
  const graded=item.type==='GRADED';
  const copyLabel=graded?`${item.provider||'Graded'} ${item.grade||''}`.trim():item.condition||'NM';
  return <div className="market-vault-card-option"><button type="button" className="market-vault-card-item" disabled={item.quantity<=0} onClick={()=>onSelect({...card,id:item.printingId,gameSlug:actualGame,language:item.language??card.language,variant:item.variant??card.variant,printingCode:item.printingCode??card.printingCode,setCode:item.setCode??card.setCode},item.id,item.quantity,item.condition||'NM')}><div className="market-vault-card-thumb"><CardArt card={card} small onImageMissing={()=>setMissing(true)}/></div><div className="market-vault-card-info"><strong>{card.name}</strong><small className="market-vault-card-meta">{showGame&&<span className="market-sell-game-badge"><span className="sr-only">{actualGame==='pokemon'?'Pokémon':'One Piece'}</span><MarketGameMark gameSlug={actualGame} compact/></span>}<span>{actualGame==='pokemon'?pokemonPublicReference({code:card.code,setCode:item.setCode??card.setCode,printingCode:item.printingCode??card.printingCode,localCardNumber:card.localCardNumber}):card.code}</span><span>{item.language??card.language??'EN'}</span><span>{copyLabel}</span></small><small className="market-vault-card-available">{item.quantity} {locale==='ID'?(item.quantity===1?'salinan tersedia':'salinan tersedia'):(item.quantity===1?'copy available':'copies available')}</small>{item.quantity<=0&&<small>{locale==='ID'?'Sudah terpakai di listing':'Reserved by a listing'}</small>}</div></button>{missing&&actualGame==='pokemon'&&<FeedbackLaunchButton className="market-vault-missing-image-report" request={{initialCategory:'missing-printing',cardCode:card.code,printingId:item.printingId}} title="Report this missing card image">Report</FeedbackLaunchButton>}</div>;
}
function MarketCardLookup({
  value,
  listings = [],
  gameSlug='one-piece',
  onViewListings,
  onAddToVault,
  onSell,
  onBuy,
  locale = 'EN',
  hideWhenEmpty=false,
}: {
  value: string;
  listings?: Listing[];
  gameSlug?: 'one-piece'|'pokemon'|'all';
  onViewListings: (card: Card) => void;
  onAddToVault: (card: Card) => void;
  onSell: (card: Card) => void;
  onBuy: (card:Card) => void;
  locale?: 'EN' | 'ID';
  hideWhenEmpty?:boolean;
}) {
  const [results, setResults] = useState<MarketCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [preview,setPreview]=useState<{card:MarketCard;origin:DOMRect}|null>(null);
  useEffect(() => {
    const term = value.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try{const found=await searchMarketCards(term,10,gameSlug);if(active)setResults(found)}catch{if(active)setResults([])}finally{if(active)setLoading(false)}
    }, 170);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [value,gameSlug]);
  const getCardListingsCount = (card: Card) => {
    const printingIds=new Set((card as MarketCard).availablePrintings?.map(item=>item.id)??[card.id]);
    return listings.filter(l => {
      if (l.card?.id === card.id || l.card?.code === card.code) return true;
      if (printingIds.has(l.printingId)) return true;
      if (l.items?.some(it => printingIds.has(it.printingId) || cardFor(it.printingId)?.code === card.code)) return true;
      return false;
    }).length;
  };
  if(hideWhenEmpty&&!results.length)return null;
  return (
    <section className="market-card-lookup" aria-live="polite">
      <header>
        <span>{locale==='ID'?'Kartu':'Cards'}</span>
        <small>
          {loading
            ? (locale === 'ID' ? 'Mencari...' : 'Searching...')
            : value.trim().length >= 2
              ? (results.length ? (locale === 'ID' ? `${results.length} kartu cocok` : `${results.length} matches`) : (locale === 'ID' ? 'Kartu tidak ditemukan' : 'No cards found'))
              : gameSlug==='pokemon'?(locale==='ID'?'Cari nama, nomor kartu, atau set Pokémon':'Search Pokémon name, card number, or set'):(locale==='ID'?'Cari nama, nomor kartu, atau set':'Search by name, card number, or set')}
        </small>
      </header>
      {loading ? (
        <div className="market-card-lookup-skeleton" role="status" aria-label={locale==='ID'?'Mencari kartu':'Searching cards'}>{Array.from({length:3},(_,index)=><article key={index}><i/><span><b/><small/><small/></span><strong/></article>)}</div>
      ) : results.length > 0 ? (
        <div>
          {results.map(card => {
            const listingsCount = getCardListingsCount(card);
            const cardGame=(card as MarketCard).gameSlug??'one-piece';
            return (
              <article key={card.id}>
                <MarketLookupCardThumb card={card as MarketCard} gameSlug={cardGame} onOpen={(selected,origin)=>setPreview({card:selected,origin})}/>
                <div className="market-card-lookup-details">
                  <strong>{card.name}</strong>
                  <div className="market-card-lookup-meta">
                    <span className="market-sell-code">{cardGame==='pokemon'?pokemonPublicReference({code:card.code,setCode:(card as MarketCard).setCode,printingCode:(card as MarketCard).printingCode,localCardNumber:(card as MarketCard).localCardNumber}):card.code}</span>
                    {cardGame==='pokemon'?<PokemonMarketType card={card as MarketCard}/>:<span>{card.type}</span>}
                    {cardGame!=='pokemon'&&card.color&&(
                      <>
                        <span>{card.color}</span>
                      </>
                    )}
                    {marketRarity(card) && (
                      <>
                        <span className="market-sell-rarity">{marketRarity(card)}</span>
                      </>
                    )}
                    {card.setCode && (
                      <>
                        <span>{card.setCode}</span>
                      </>
                    )}
                  </div>
                  {listingsCount > 0 && (
                    <span className="market-card-lookup-badge">
                      {listingsCount} {locale === 'ID' ? 'listing tersedia di Market' : (listingsCount === 1 ? 'listing available' : 'listings available')}
                    </span>
                  )}
                </div>
                <div className="market-card-lookup-actions">
                  <button type="button" className="market-lookup-detail-link" onClick={event=>setPreview({card:card as MarketCard,origin:event.currentTarget.getBoundingClientRect()})}><OpenDetails size={14}/>{locale==='ID'?'Detail':'Details'}</button>
                  <button type="button" className="btn-accent" onClick={() => onViewListings(card)}>{listingsCount>0?(locale==='ID'?`Listing (${listingsCount})`:`Listings (${listingsCount})`):(locale==='ID'?'Lihat listing':'View listings')}</button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><button type="button" className="market-lookup-more" aria-label={locale==='ID'?'Tindakan lainnya':'More card actions'} title={locale==='ID'?'Tindakan lainnya':'More actions'}><MoreActions size={19}/></button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="market-lookup-menu">
                      <DropdownMenuItem onSelect={()=>onSell(card)}>{locale==='ID'?'Jual kartu':'Sell this card'}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={()=>onBuy(card)}>{locale==='ID'?'Buat permintaan beli':'Looking to buy'}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={()=>onAddToVault(card)}>{locale==='ID'?'Tambahkan ke Vault':'Add to Vault'}</DropdownMenuItem>
                      <DropdownMenuItem asChild><WishlistButton printingId={card.id} language={locale}/></DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </article>
            );
          })}
        </div>
      ) : value.trim().length >= 2 ? (
        <div className="market-feed-empty" style={{ minHeight: 180, padding: '24px 18px' }}>
          <p>{locale==='ID'?`Tidak ada hasil untuk "${value}"`:`No matches for "${value}"`}</p>
        </div>
      ) : (
        <div className="market-feed-empty" style={{ minHeight: 180, padding: '28px 18px' }}>
          <p>{gameSlug==='pokemon'
            ? (locale==='ID'?'Cari nama, nomor kartu, atau set. Saring berdasarkan tipe energi, jenis kartu, rarity, tahap, ilustrator, dan HP.':'Search by name, card number, or set. Filter by energy type, card type, rarity, stage, illustrator, and HP.')
            : (locale==='ID'?'Cari kartu, produk tersegel, atau aksesori berdasarkan nama.':'Search cards, sealed products, or accessories by name.')}</p>
        </div>
      )}
      {preview&&<CardPreviewModal card={preview.card} origin={preview.origin} language={preview.card.language==='JP'?'JP':preview.card.language==='ID'?'ID':'EN'} cards={results.filter(item=>((item as MarketCard).gameSlug??'one-piece')===(preview.card.gameSlug??'one-piece'))} initialPrintingId={preview.card.id} gameSlug={preview.card.gameSlug??'one-piece'} onClose={()=>setPreview(null)} onNavigate={card=>setPreview(current=>current?{...current,card:card as MarketCard}:current)}/>}
    </section>
  );
}
function MarketProductLookup({value,listings,locale,onViewListings,onCreateListing}:{value:string;listings:Listing[];locale:'EN'|'ID';onViewListings:(name:string)=>void;onCreateListing:(type:'WTS'|'WTB',product:SealedProduct)=>void}){
  const [visibleCount,setVisibleCount]=useState(8);
  const [details,setDetails]=useState<SealedProduct>();
  const term=normalizeSealedProductQuery(value);
  if(term.length<2)return null;
  const matches=sealedProducts.filter(product=>matchesSealedProductQuery(`${product.name} ${product.setCode} ${sealedProductKinds[product.kind]} ${product.edition}`,term));
  const generalMatches=listings.flatMap(listing=>(listing.items??[]).filter(item=>item.generalProduct&&matchesSealedProductQuery(`${listing.title} ${item.generalProduct.category} ${item.generalProduct.brand??''} ${item.generalProduct.model??''} ${JSON.stringify(item.generalProduct.attributes??{})}`,term)).map(item=>({listing,item}))).slice(0,8);
  if(!matches.length&&!generalMatches.length)return null;
  return <section className="market-product-lookup" aria-label={locale==='ID'?'Produk yang cocok':'Matching products'}>
    <header><strong>{locale==='ID'?'Produk':'Products'}</strong><span>{matches.length+generalMatches.length} {locale==='ID'?'hasil':'matches'}</span></header>
    <div>{matches.slice(0,visibleCount).map(product=>{
      const count=listings.filter(listing=>listing.printingId===product.id||listing.items?.some(item=>item.sealedProductId===product.id)).length;
      const name=sealedProductDisplayName(product);
      return <article key={product.id}>
        <button type="button" className="market-product-lookup-art" aria-label={locale==='ID'?`Lihat detail ${name}`:`View ${name} details`} onClick={()=>setDetails(product)}><img src={product.imageUrl} alt="" loading="lazy"/></button>
        <span className="market-product-lookup-copy"><strong>{name}</strong><small>{sealedProductKinds[product.kind]}</small><small>{sealedProductPublicCode(product)}<span>{sealedProductLanguage(product)}</span></small></span>
        <span className="market-product-lookup-actions">{count>0?<small>{count} {locale==='ID'?'listing':'listings'}</small>:<small>{locale==='ID'?'Belum ada listing':'No listings yet'}</small>}<button type="button" className="market-product-details-trigger" onClick={()=>setDetails(product)}>{locale==='ID'?'Detail':'Details'}</button><button type="button" className="btn-accent" onClick={()=>onViewListings(name)}>{locale==='ID'?'Listing':'Listings'}</button></span>
      </article>;
    })}</div>
    {visibleCount<matches.length&&<footer className="market-product-load-more"><button type="button" onClick={()=>setVisibleCount(count=>count+16)}>{locale==='ID'?'Tampilkan produk lainnya':'Show more products'}</button></footer>}
    {generalMatches.length>0&&<div className="market-product-general-results"><header><strong>{locale==='ID'?'Barang dari penjual':'Items from sellers'}</strong><span>{generalMatches.length} {locale==='ID'?'listing':'listings'}</span></header>{generalMatches.map(({listing,item})=><article key={`${listing.id}:${item.printingId}`}><span className="market-product-lookup-art">{item.photoUrls?.[0]||item.card?.imageUrl?<img src={item.photoUrls?.[0]??item.card?.imageUrl} alt="" loading="lazy"/>:null}</span><span className="market-product-lookup-copy"><strong>{listing.title}</strong><small>{generalMarketCategoryLabel(item.generalProduct!.category,locale)}</small><small>{[item.generalProduct?.brand,item.generalProduct?.model].filter(Boolean).join(' ')}</small></span><span className="market-product-lookup-actions"><small>{formatMoney(item.unitAmount??listing.amount,listing.currency)}</small><button type="button" className="btn-accent" onClick={()=>onViewListings(listing.title)}>{locale==='ID'?'Lihat':'View'}</button></span></article>)}</div>}
    <Dialog open={Boolean(details)} onOpenChange={open=>{if(!open)setDetails(undefined)}}><DialogContent className="market-product-details-dialog"><DialogHeader><DialogTitle>{details?sealedProductDisplayName(details):''}</DialogTitle><DialogDescription>{details?sealedProductKinds[details.kind]:''}</DialogDescription></DialogHeader>{details&&<><div className="market-product-details-main"><span className="market-product-details-art">{details.imageUrl&&<img src={details.imageUrl} alt=""/>}</span><div className="market-product-details-copy"><strong>{sealedProductPublicCode(details)||details.setCode}</strong><span>{sealedProductLanguage(details)}</span>{details.releaseDate&&<span>{new Intl.DateTimeFormat(locale==='ID'?'id-ID':'en-US',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(`${details.releaseDate}T00:00:00Z`))}</span>}</div></div>{details.contents&&<p className="market-product-details-contents">{details.contents}</p>}<a className="market-product-source-link" href={details.sourceUrl} target="_blank" rel="noreferrer">{locale==='ID'?'Lihat detail produk resmi':'Official product details'}<OpenDetails size={14}/></a><div className="market-product-details-actions"><button type="button" className="button secondary" onClick={()=>{onViewListings(sealedProductDisplayName(details));setDetails(undefined)}}>{locale==='ID'?'Lihat listing':'View listings'}</button><button type="button" className="button secondary" onClick={()=>{onCreateListing('WTB',details);setDetails(undefined)}}>{locale==='ID'?'Cari untuk dibeli':'Looking to buy'}</button><button type="button" className="button" onClick={()=>{onCreateListing('WTS',details);setDetails(undefined)}}>{locale==='ID'?'Jual produk':'Sell product'}</button></div></>}</DialogContent></Dialog>
  </section>;
}

export function Market({initialCards=[],modalOnly=false,listenForDeliveryEvents=false,initialSellPrinting,initialSellType,initialGameSlug}:{initialCards?:string[];modalOnly?:boolean;listenForDeliveryEvents?:boolean;initialSellPrinting?:string;initialSellType?:'WTS'|'WTB'|'WTA';initialGameSlug?:'one-piece'|'pokemon'}) {
  const {data,loading:accountLoading,refresh:refreshAccount}=useAccount();
  const listingLimits=useMarketListingLimits(`${data?.profile?.id??'anonymous'}:${data?.profile?.tier??'free'}:${data?.profile?.pro_billing_period??'monthly'}`);
  const router=useRouter();
  const searchParams=useSearchParams();
  const [marketCategory,setMarketCategory]=useState<'tcg'|'other'|'mixed'>(()=>{
    const hasTcgScope=Boolean(initialGameSlug||searchParams.get('game')||searchParams.get('scope'));
    return searchParams.get('category')==='other'?(hasTcgScope?'mixed':'other'):'tcg';
  });
  const [gameSlug,setGameSlug]=useState<MarketGameScope>(initialGameSlug??(searchParams.get('scope')==='all'||searchParams.get('game')==='all'?'all':searchParams.get('game')==='pokemon'?'pokemon':'one-piece'));
  const [listings,setListings]=useState<Listing[]>([]);
  const [listingsLoading,setListingsLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [lang,setLang]=useState<'all'|'EN'|'JP'|'ID'>('all');
  const [sort,setSort]=useState<'newest'|'price_asc'|'price_desc'>('newest');
  const [tradeScopeFilter,setTradeScopeFilter]=useState<'all'|'ID_ONLY'|'GLOBAL'>('all');
  const feedListRef=useRef<HTMLElement|null>(null);
  const previousFeedPositions=useRef<Map<string,{left:number;top:number}>|null>(null);
  const [tradeTypes,setTradeTypes]=useState<Array<'WTS'|'WTB'|'WTA'>>(['WTS','WTB','WTA']);
  const [onePieceItemTypes,setOnePieceItemTypes]=useState<string[]>([]);
  const [pokemonItemTypes,setPokemonItemTypes]=useState<string[]>([]);
  const [otherCategories,setOtherCategories]=useState<GeneralMarketCategory[]>([]);
  const [filterMotionKey,setFilterMotionKey]=useState<0|1|null>(null);
  const [listingView,setListingView]=useState<'list'|'grid'>('list');
  const [feedScope,setFeedScope]=useState<'listings'|'cards'>('listings');
  const [open,setOpen]=useState(()=>!modalOnly&&Boolean(searchParams.get('sell')&&searchParams.get('sell')!=='open'));
  const [directSellLoading,setDirectSellLoading]=useState(()=>!modalOnly&&Boolean(searchParams.get('sell')&&searchParams.get('sell')!=='open'));
  const queuedSellPrinting=useRef('');
  const initialSellHandled=useRef(false);
  const [bulkListingOpen,setBulkListingOpen]=useState(false);
  const directSellSearchHandled=useRef(false);
  const configLoadVersion=useRef(0);
  const [busy,setBusy]=useState(false);
  const [saveError,setSaveError]=useState('');
  const [locale,setLocale]=useState<'EN'|'ID'>(useRouteLocale());
  const [visitorCountry,setVisitorCountry]=useState<string|null>(locale==='ID'?'ID':null);
  useEffect(()=>{
    if(modalOnly)return;
    if(locale==='ID'){setVisitorCountry('ID');setTradeScopeFilter('all');return;}
    let cancelled=false;
    fetch('/api/visitor-region',{cache:'no-store'})
      .then(res=>res.ok?res.json() as Promise<{country?:string}>:null)
      .then(data=>{
        if(cancelled||!data)return;
        const country=String(data.country??'').trim().toUpperCase()||'ID';
        setVisitorCountry(country);
        if(country==='ID')setTradeScopeFilter('all');
      })
      .catch(()=>{});
    return()=>{cancelled=true;};
  },[locale,modalOnly]);
  const [accountPanel,setAccountPanel]=useState<'listings'|'offers'|'orders'|'saved'|null>(()=>{if(modalOnly)return null;const activity=searchParams.get('activity');return activity==='offers'||activity==='orders'||activity==='listings'||activity==='saved'?activity:null});
  const [quickPanel,setQuickPanel]=useState<'profile'|'vault'|'wishlist'|null>(()=>!modalOnly&&['delivery','payouts'].includes(searchParams.get('profile')??'')?'profile':null);
  const [activityCounts,setActivityCounts]=useState({listings:0,offers:0,orders:0});
  const [cartCount,setCartCount]=useState(0);
  const profileId=String(data?.profile?.id??'');
  useEffect(()=>{
    const sync=()=>{try{const cart=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'null') as {lines?:Array<{items?:Array<{quantity?:number}>}>}|null;setCartCount((cart?.lines??[]).reduce((sum,line)=>sum+(line.items??[]).reduce((total,item)=>total+(Number(item.quantity)||0),0),0))}catch{setCartCount(0)}};
    sync();window.addEventListener('vivreplay:market-cart-updated',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('vivreplay:market-cart-updated',sync);window.removeEventListener('storage',sync)};
  },[]);
  useEffect(()=>{if(modalOnly)return;const profileTab=searchParams.get('profile');if(profileTab==='delivery'||profileTab==='payouts'){setProfileQuickTab(profileTab);setAccountPanel(null);setQuickPanel('profile')}},[searchParams,modalOnly]);
  // Bundle & Card Listing Draft State
  const [bundleCards,setBundleCards]=useState<ListingBundleCard[]>([]);
  const [bundleProducts,setBundleProducts]=useState<ListingBundleProduct[]>([]);
  const [sealedMode,setSealedMode]=useState(false);
  const [composerProduct,setComposerProduct]=useState<SealedProduct>();
  const [publishedShare,setPublishedShare]=useState<PublishedShare|null>(null);
  const [configuringCard,setConfiguringCard]=useState<MarketCard|null>(null);
  const [cardPrintings,setCardPrintings]=useState<CardPrintingItem[]>([]);
  const [selectedPrintingId,setSelectedPrintingId]=useState<string>('');
  const [searchSource,setSearchSource]=useState<'catalog'|'vault'|'wishlist'>('catalog');
  const [listingGameScope,setListingGameScope]=useState<'one-piece'|'pokemon'|'all'>(gameSlug);
  const [cardSearch,setCardSearch]=useState('');
  const [isAddingAnother,setIsAddingAnother]=useState(false);
  // Active Card Config Inputs
  const [itemPrice,setItemPrice]=useState('');
  const itemPriceEdited=useRef(false);
  const [itemQuantity,setItemQuantity]=useState(1);
  const [itemCondition,setItemCondition]=useState('NM');
  const [itemProductType,setItemProductType]=useState<'RAW'|'GRADED'>('RAW');
  const [wantedGradingCompany,setWantedGradingCompany]=useState('PSA');
  const [wantedGrade,setWantedGrade]=useState('10');
  const [itemInstance,setItemInstance]=useState('');
  const [itemPhotoIds,setItemPhotoIds]=useState<string[]>([]);
  const [itemPhotoUploading,setItemPhotoUploading]=useState(false);
  // Overall Listing Inputs
  const [listingTitle,setListingTitle]=useState('');
  const [listingPrice,setListingPrice]=useState('');
  const [listingType,setListingType]=useState<'WTS'|'WTB'|'WTA'>('WTS');
  const [listingTradeScope,setListingTradeScope]=useState<TradeScope>('ID_ONLY');
  const [listingCurrency,setListingCurrency]=useState<MarketCurrency>('IDR');
  const [intlShippingFee,setIntlShippingFee]=useState('');
  const [intlShippingNote,setIntlShippingNote]=useState('');
  const [partnerOpen,setPartnerOpen]=useState(false);
  const [auctionIncrement,setAuctionIncrement]=useState('10000');
  const [auctionBuyNowPrice,setAuctionBuyNowPrice]=useState('');
  const [cardOpenBid,setCardOpenBid]=useState('');
  const [auctionBundleMode,setAuctionBundleMode]=useState<'separate'|'multi'|'lot'>('separate');
  const [editingBundleCard,setEditingBundleCard]=useState(false);
  const [auctionDurationMode,setAuctionDurationMode]=useState<'ROLLING_24H'|'ROLLING_48H'|'FIXED'>('ROLLING_24H');
  const [auctionStartMode,setAuctionStartMode]=useState<'immediate'|'scheduled'>('immediate');
  const [auctionStartsAt,setAuctionStartsAt]=useState(()=>{
    const target=new Date(Date.now()+60*60*1000);
    const pad=(n:number)=>String(n).padStart(2,'0');
    return `${target.getFullYear()}-${pad(target.getMonth()+1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
  });
  const [auctionFixedHours,setAuctionFixedHours]=useState('48');
  const [auctionFixedMode,setAuctionFixedMode]=useState<'preset'|'custom'>('preset');
  const [auctionFixedEndsAt,setAuctionFixedEndsAt]=useState(()=>{
    const target=new Date(Date.now()+48*60*60*1000);
    const pad=(n:number)=>String(n).padStart(2,'0');
    return `${target.getFullYear()}-${pad(target.getMonth()+1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
  });
  const [liveListingFeePercent,setLiveListingFeePercent]=useState<number|null>(null);
  const [listingNegotiable,setListingNegotiable]=useState(true);
  const [sellerCoversBuyerFee,setSellerCoversBuyerFee]=useState(false);
  const [listingCity,setListingCity]=useState('');
  const [buyerCity,setBuyerCity]=useState('');
  const [profileQuickTab,setProfileQuickTab]=useState<'account'|'delivery'|'payouts'>(()=>!modalOnly&&searchParams.get('profile')==='payouts'?'payouts':'account');
  const [profileQuickEditDeliveryAddress,setProfileQuickEditDeliveryAddress]=useState(false);
  const pendingDeliverySetup=useRef<boolean|null>(null);
  const openDeliverySetup=useCallback(()=>{
    setProfileQuickTab('delivery');
    setProfileQuickEditDeliveryAddress(true);
    setAccountPanel(null);
    setQuickPanel('profile');
  },[]);
  useEffect(()=>{
    if(modalOnly&&!listenForDeliveryEvents)return;
    const delivery=(event:Event)=>{
      const detail=(event as CustomEvent<{editAddress?:boolean}>).detail;
      const editAddress=Boolean(detail?.editAddress);
      if(accountLoading){pendingDeliverySetup.current=editAddress;return;}
      if(!data?.profile){window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));return;}
      if(editAddress)openDeliverySetup();
      else{setProfileQuickTab('delivery');setProfileQuickEditDeliveryAddress(false);setAccountPanel(null);setQuickPanel('profile');}
    };
    window.addEventListener('vivreplay:open-market-delivery',delivery);
    return()=>window.removeEventListener('vivreplay:open-market-delivery',delivery);
  },[modalOnly,listenForDeliveryEvents,accountLoading,data?.profile?.id,openDeliverySetup]);
  useEffect(()=>{
    if((modalOnly&&!listenForDeliveryEvents)||accountLoading||pendingDeliverySetup.current===null)return;
    const editAddress=pendingDeliverySetup.current;
    pendingDeliverySetup.current=null;
    if(!data?.profile){window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));return;}
    if(editAddress)openDeliverySetup();
    else{setProfileQuickTab('delivery');setProfileQuickEditDeliveryAddress(false);setAccountPanel(null);setQuickPanel('profile');}
  },[modalOnly,listenForDeliveryEvents,accountLoading,data?.profile?.id,openDeliverySetup]);
  useEffect(()=>{
    if(!open||!data?.profile?.id)return;
    let active=true;
    fetch('/api/checkout/market',{cache:'no-store'}).then(async response=>{
      if(!response.ok)return;
      const result=await response.json() as {sellerFeePercent?:number};
      if(active&&Number.isFinite(result.sellerFeePercent))setLiveListingFeePercent(result.sellerFeePercent!);
    }).catch(()=>undefined);
    return()=>{active=false};
  },[open,data?.profile?.id]);
  // Benchmark State
  const [benchmark,setBenchmark]=useState<MarketBenchmark|null>(null);
  const [benchmarkLoading,setBenchmarkLoading]=useState(false);
  const [benchmarkMultiplier,setBenchmarkMultiplier]=useState(100);
  // Vault Sync Form
  const [collectionOpen,setCollectionOpen]=useState(false);
  const [collectionCardTarget,setCollectionCardTarget]=useState<ListingBundleCard|null>(null);
  const [marketVaultCard,setMarketVaultCard]=useState<Card|null>(null);
  const [marketVaultOpen,setMarketVaultOpen]=useState(false);
  useEffect(()=>{
    const language=window.localStorage.getItem('vivreplay-locale')==='ID'?'ID':'EN';
    setLocale(language);
    document.documentElement.lang=language==='ID'?'id':'en';
    const onLocale=(event:Event)=>setLocale((event as CustomEvent<'EN'|'ID'>).detail==='ID'?'ID':'EN');
    window.addEventListener('vivreplay:locale',onLocale);
    return()=>window.removeEventListener('vivreplay:locale',onLocale);
  },[]);
  // Prefill shipping origin city directly from signed-in seller's origin
  useEffect(()=>{
    if(!data?.profile)return;
    let active=true;
    const loadSavedCity=(event?:Event)=>{
      const customCity=(event as CustomEvent<{city?:string}>)?.detail?.city?.trim();
      if(customCity){
        setBuyerCity(customCity);
        setListingCity(customCity);
        window.localStorage.setItem('vivreplay-seller-city',customCity);
      }
      void api<{origin?:{city?:string}|null}>('/api/shipping/origin',undefined,'GET')
        .then(res=>{
          if(!active)return;
          const city=res?.origin?.city?.trim()??'';
          if(city){
            setBuyerCity(city);
            setListingCity(city);
            window.localStorage.setItem('vivreplay-seller-city',city);
          }else if(!customCity){
            const saved=window.localStorage.getItem('vivreplay-seller-city');
            if(saved){
              setListingCity(saved);
              setBuyerCity(saved);
            }
          }
        })
        .catch(()=>{if(active&&!customCity)setBuyerCity('')});
    };
    loadSavedCity();
    window.addEventListener('vivreplay:shipping-updated',loadSavedCity);
    return()=>{active=false;window.removeEventListener('vivreplay:shipping-updated',loadSavedCity)};
  },[data?.profile?.id]);
  const refreshFeedRef=useRef<()=>Promise<void>>(async()=>{});
  const activityOrdersRef=useRef(activityCounts.orders);
  async function refresh(){
    if(!listings.length)setListingsLoading(true);
    try{
      const response=await fetch(`/api/listings?game=${includeOther?'all':gameSlug}`,{cache:'no-store'});
      const result=await response.json() as {listings?:Listing[];error?:string};
      if(!response.ok||!result.listings)throw new Error(result.error||'Live listings are temporarily unavailable. Please retry.');
      setListings(result.listings);
      setError('');
    }catch(cause){
      setError(cause instanceof Error?cause.message:(locale==='ID'?'Listing tidak dapat dimuat sementara. Silakan coba lagi.':'Live listings are temporarily unavailable. Please retry.'));
    }finally{setListingsLoading(false)}
  }
  refreshFeedRef.current=refresh;
  useEffect(()=>{if(!modalOnly)void refresh()},[modalOnly,gameSlug,marketCategory]);
  useEffect(()=>{
    if(modalOnly)return;
    const hasTcgScope=Boolean(initialGameSlug||searchParams.get('game')||searchParams.get('scope'));
    setMarketCategory(searchParams.get('category')==='other'?(hasTcgScope?'mixed':'other'):'tcg');
    if(searchParams.get('scope')==='all'||searchParams.get('game')==='all'){
      setGameSlug('all');
      return;
    }
    setGameSlug(searchParams.get('game')==='pokemon'?'pokemon':'one-piece');
  },[modalOnly,searchParams,initialGameSlug]);
  const toggleOtherScope=()=>{
    const includeTcg=marketCategory==='tcg'||marketCategory==='mixed';
    const includeOther=marketCategory==='other'||marketCategory==='mixed';
    const nextCategory=includeOther?'tcg':(includeTcg?'mixed':'other');
    setMarketCategory(nextCategory);setFeedScope('listings');setTradeTypes(['WTS','WTB','WTA']);setLang('all');
    const params=new URLSearchParams(window.location.search);
    if(nextCategory==='other'||nextCategory==='mixed')params.set('category','other');else params.delete('category');
    if(nextCategory==='other'){params.delete('scope');params.delete('game');}
    if(nextCategory==='mixed'&&gameSlug==='one-piece'&&!params.has('scope')&&!params.has('game'))params.set('game','one-piece');
    if(nextCategory==='tcg'&&!params.has('scope')&&!params.has('game'))setGameSlug('one-piece');
    if(query.trim())params.set('card',query.trim());
    router.replace(`${window.location.pathname}${params.size?`?${params}`:''}`,{scroll:false});
  };
  const toggleGame=(target:'one-piece'|'pokemon')=>{
    const tcgActive=marketCategory==='tcg'||marketCategory==='mixed';
    const otherActive=marketCategory==='other'||marketCategory==='mixed';
    if(!tcgActive){
      setGameSlug(target);setMarketCategory(otherActive?'mixed':'tcg');setFeedScope('listings');setLang('all');setTradeTypes(['WTS','WTB','WTA']);
      const params=new URLSearchParams(window.location.search);params.delete('scope');if(target==='pokemon')params.set('game','pokemon');else if(otherActive)params.set('game','one-piece');else params.delete('game');
      if(otherActive)params.set('category','other');else params.delete('category');
      if(query.trim())params.set('card',query.trim());
      router.replace(`${window.location.pathname}?${params}`,{scroll:false});return;
    }
    const targetEnabled=gameSlug==='all'||gameSlug===target;
    if(targetEnabled&&gameSlug===target){
      if(!otherActive)return;
      setMarketCategory('other');setFeedScope('listings');setLang('all');setTradeTypes(['WTS','WTB','WTA']);
      const params=new URLSearchParams(window.location.search);params.delete('scope');params.delete('game');
      if(query.trim())params.set('card',query.trim());
      router.replace(`${window.location.pathname}${params.size?`?${params}`:''}`,{scroll:false});return;
    }
    const next=gameSlug==='all'?(target==='one-piece'?'pokemon':'one-piece'):'all';
    setGameSlug(next);setLang('all');setTradeTypes(['WTS','WTB','WTA']);setFeedScope('listings');
    const params=new URLSearchParams(window.location.search);
    if(next==='all'){params.set('scope','all');params.delete('game');}
    else {params.delete('scope');if(next==='pokemon')params.set('game','pokemon');else params.delete('game');}
    if(query.trim())params.set('card',query.trim());
    router.replace(`${window.location.pathname}${params.size?`?${params}`:''}`,{scroll:false});
  };
  const listingHref=(listing:Pick<Listing,'title'|'id'>,targetGame:MarketGameScope=gameSlug)=>{
    const path=marketListingPath(listing.title,listing.id);
    const params=new URLSearchParams();
    if(marketCategory==='other'||marketCategory==='mixed')params.set('category','other');
    if(marketCategory!=='other'&&targetGame==='pokemon')params.set('game','pokemon');
    else if(marketCategory!=='other'&&targetGame==='all')params.set('scope','all');
    return `${path}${params.size?`?${params}`:''}`;
  };
  useEffect(()=>{
    if(modalOnly)return;
    let timer:number|undefined;
    const queueRefresh=()=>{if(document.visibilityState!=='visible')return;if(timer)window.clearTimeout(timer);timer=window.setTimeout(()=>{timer=undefined;void refreshFeedRef.current()},180)};
    const onStorage=(event:StorageEvent)=>{if(event.key==='vivreplay:market-data-updated')queueRefresh()};
    const onVisibility=()=>{if(document.visibilityState==='visible')queueRefresh()};
    window.addEventListener('vivreplay:market-data-updated',queueRefresh);
    window.addEventListener('storage',onStorage);
    document.addEventListener('visibilitychange',onVisibility);
    return()=>{if(timer)window.clearTimeout(timer);window.removeEventListener('vivreplay:market-data-updated',queueRefresh);window.removeEventListener('storage',onStorage);document.removeEventListener('visibilitychange',onVisibility)};
  },[modalOnly]);
  useEffect(()=>{
    if(!profileId||modalOnly)return;
    let active=true;
    const update=async()=>{if(document.visibilityState!=='visible')return;const counts=await loadMarketActivityCounts(profileId);if(!active||!counts)return;if(counts.orders>activityOrdersRef.current)void refreshFeedRef.current();activityOrdersRef.current=counts.orders;setActivityCounts(counts)};
    const onVisibility=()=>{if(document.visibilityState==='visible')void update()};
    void update();const timer=window.setInterval(()=>void update(),120_000);document.addEventListener('visibilitychange',onVisibility);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisibility)};
  },[profileId]);
  useEffect(()=>{
    if(!accountPanel||accountPanel==='saved')return;
    setActivityCounts(current=>({...current,[accountPanel]:0}));
    void fetch('/api/market/activity',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({section:accountPanel})}).catch(()=>undefined);
  },[accountPanel]);
  useEffect(()=>{
    const card=searchParams.get('search')??searchParams.get('card');
    if(!card)return;
    setQuery(cardFor(card)?.name??card);
  },[searchParams]);
  // Load printings and benchmark whenever a card is opened for configuration
  const loadCardForConfig=async(card:Card,presetInstanceId?:string,presetQty=1,presetCondition='NM')=>{
    const identity=marketCardIdentity(card);
    const sameCardCopies=bundleCards.filter(item=>marketCardIdentity(item.card)===identity).reduce((sum,item)=>sum+item.quantity,0);
    const cardTypes=new Set(bundleCards.map(item=>marketCardIdentity(item.card)));
    if(sameCardCopies>=listingLimits.maxCopiesPerCard){toast.error(listingLimitMessage('too-many-copies-of-card',locale,listingLimits));return;}
    if(!cardTypes.has(identity)&&cardTypes.size>=listingLimits.maxCardTypes){toast.error(listingLimitMessage('too-many-types',locale,listingLimits));return;}
    const loadVersion=++configLoadVersion.current;
    const requestedPrintingId=data?.collection.find(item=>item.id===presetInstanceId)?.printingId??card.id;
    setConfiguringCard(card as MarketCard);
    setCardPrintings([]);
    setSelectedPrintingId('');
    setItemQuantity(Math.max(1,Math.min(presetQty,listingLimits.maxCopiesPerCard-sameCardCopies,listingLimits.maxListingCopies-bundleCards.reduce((sum,item)=>sum+item.quantity,0))));
    setItemCondition(presetCondition);
    setItemInstance(presetInstanceId||'');
    setItemProductType(presetInstanceId&&data?.collection.find(item=>item.id===presetInstanceId)?.type==='GRADED'?'GRADED':'RAW');
    setWantedGradingCompany('PSA');
    setWantedGrade('10');
    setItemPrice('');
    itemPriceEdited.current=false;
    setBenchmarkMultiplier(100);
    if((card as MarketCard).availablePrintings?.length){
      const list=uniqueCardPrintings((card as MarketCard).availablePrintings!);
      if(list.length){
        setCardPrintings(list);
        const chosen=list.find(p=>p.id===requestedPrintingId)||list.find(p=>p.language===card.language)||list[0];
        setConfiguringCard({...card,availablePrintings:list});
        setSelectedPrintingId(chosen.id);
        return;
      }
    }
    try{
      const response=await fetch(`/api/cards/${encodeURIComponent(card.code)}?game=${(card as MarketCard).gameSlug??gameSlug}`,{cache:'force-cache'});
      const payload=await response.json() as {printings?:Array<{id:string;language:string;variant:string|null;rarity:string|null;set_code:string|null;printing_code:string|null;card_image_url:string|null;tcg_card_assets?:Array<{kind:string;object_key:string}>}>};
      if(loadVersion!==configLoadVersion.current)return;
      const list=uniqueCardPrintings((payload.printings??[]) as CardPrintingItem[]);
      if(response.ok&&list.length){
        setCardPrintings(list);
        const chosen=list.find(p=>p.id===requestedPrintingId)||list.find(p=>p.language===card.language)||list[0];
        setConfiguringCard(prev=>prev?{...prev,availablePrintings:list}:prev);
        setSelectedPrintingId(chosen.id);
        return;
      }
    }catch{}
    if(loadVersion!==configLoadVersion.current)return;
    const defaultPrinting:CardPrintingItem={
      id:card.id,
      language:card.language??'EN',
      variant:card.variant??'Standard',
      printing_code:card.printingCode??card.code,
      card_image_url:card.imageUrl??null,
      rarity:card.rarity,
      set_code:card.setCode,
    };
    setCardPrintings([defaultPrinting]);
    setSelectedPrintingId(defaultPrinting.id);
  };
  // Direct sell URL support (e.g. ?sell=<id>)
  useEffect(()=>{
    if(modalOnly)return;
    const sell=searchParams.get('sell');
    if(!sell)return;
    if(accountLoading)return;
    if(sell==='open'){
      if(!directSellSearchHandled.current){directSellSearchHandled.current=true;beginListing();}
      return;
    }
    const legacy=cardFor(sell);
    if(legacy){
      sellCard(legacy);
      return;
    }
    let active=true;
    void (async()=>{
      try{
        const response=await fetch(`/api/cards/printing/${encodeURIComponent(sell)}`,{cache:'no-store'});
        if(!active)return;
        if(!response.ok){setDirectSellLoading(false);return;}
        const row=await response.json() as {id:string;code:string;name:string;color:string;cardType:Card['type'];cost:number;power:number;effect:string;imageUrl:string|null;rarity:string|null;setCode:string|null;language:string;printingCode?:string|null;variant?:string|null;objectKey?:string|null};
        if(!active)return;
        const cardObj:Card={id:row.id,code:row.code,name:displayCardName(row.name,row.code),color:row.color,type:row.cardType,cost:row.cost,power:row.power,rarity:row.rarity??'',art:0,effect:row.effect,imageUrl:row.imageUrl??undefined,imageSource:'external',setCode:row.setCode??undefined,language:row.language,printingCode:row.printingCode??undefined,variant:row.variant??undefined,assetPath:row.objectKey??undefined};
        sellCard(cardObj);
      }catch{
        if(active)setDirectSellLoading(false);
      }
    })();
    return()=>{active=false};
  },[searchParams,accountLoading,data,modalOnly]);
  // Fetch benchmark whenever selected printing changes
  useEffect(()=>{
    if(!selectedPrintingId){
      setBenchmark(null);
      setBenchmarkLoading(false);
      return;
    }
    let active=true;
    setBenchmark(null);
    setBenchmarkLoading(true);
    fetch(`/api/market/benchmark?printingId=${encodeURIComponent(selectedPrintingId)}`)
      .then(async res=>res.ok?(await res.json() as {benchmark?:MarketBenchmark|null}):{benchmark:null})
      .then(result=>{
        if(active){
          setBenchmark(result.benchmark??null);
        }
      })
      .catch(()=>{if(active)setBenchmark(null)})
      .finally(()=>{if(active)setBenchmarkLoading(false)});
    return()=>{active=false};
  },[selectedPrintingId]);
  useEffect(()=>{
    if(!benchmark||itemPriceEdited.current)return;
    const yytIdr=benchmark.normalizedAmount||Math.round(benchmark.amount*110);
    const suggested=Math.round(yytIdr*benchmarkMultiplier/100);
    setItemPrice(String(suggested));
    setCardOpenBid(String(suggested>1000?Math.max(1000,Math.round((suggested*0.6)/1000)*1000):suggested));
    if(listingType==='WTA')setAuctionBuyNowPrice(String(suggested));
  },[benchmark,benchmarkMultiplier]);
  useEffect(()=>{
    if(!benchmark||!itemPriceEdited.current||!Number(itemPrice))return;
    const yytIdr=benchmark.normalizedAmount||Math.round(benchmark.amount*110);
    setBenchmarkMultiplier(Math.round(Number(itemPrice)/yytIdr*1000)/10);
  },[benchmark,itemPrice]);
  const activeCardObj=useMemo(()=>{
    if(!configuringCard)return undefined;
    const chosen=cardPrintings.find(p=>p.id===selectedPrintingId);
    return chosen?printingToCard(configuringCard,chosen):configuringCard;
  },[configuringCard,cardPrintings,selectedPrintingId]);
  const ownedCopiesForConfig=useMemo(()=>{
    if(!activeCardObj)return [];
    return matchingPrintingCopies(data?.collection??[],selectedPrintingId).map(copy=>({...copy,quantity:Math.max(0,copy.quantity-(copy.listedQuantity??0)-bundleCards.filter(item=>item.instanceId===copy.id).reduce((sum,item)=>sum+item.quantity,0))})).filter(copy=>copy.quantity>0);
  },[activeCardObj,data?.collection,selectedPrintingId,bundleCards]);
  const selectedVaultCopy=ownedCopiesForConfig.find(copy=>copy.id===itemInstance);
  const configuredProductType=listingType==='WTB'?itemProductType:selectedVaultCopy?.type??'RAW';
  useEffect(()=>{
    const copy=ownedCopiesForConfig.find(c=>c.id===itemInstance)??ownedCopiesForConfig[0];
    setItemInstance(copy?.id??'');
    if(copy){setItemCondition(copy.condition||'NM');setItemQuantity(quantity=>Math.min(quantity,copy.quantity));}
  },[ownedCopiesForConfig,itemInstance]);
  const printingLanguages=useMemo(()=>[...new Set(cardPrintings.map(item=>item.language))],[cardPrintings]);
  const printingLang=cardPrintings.find(item=>item.id===selectedPrintingId)?.language??configuringCard?.language??'EN';
  const printingStripRef=useRef<HTMLDivElement|null>(null);
  const [printingStripScroll,setPrintingStripScroll]=useState({left:false,right:false});
  const updatePrintingStripScroll=useCallback(()=>{
    const el=printingStripRef.current;
    if(!el){setPrintingStripScroll({left:false,right:false});return;}
    const left=el.scrollLeft>4;
    const right=el.scrollLeft+el.clientWidth<el.scrollWidth-4;
    setPrintingStripScroll(prev=>(prev.left===left&&prev.right===right?prev:{left,right}));
  },[]);
  useEffect(()=>{
    const raf=window.requestAnimationFrame(updatePrintingStripScroll);
    window.addEventListener('resize',updatePrintingStripScroll);
    return()=>{window.cancelAnimationFrame(raf);window.removeEventListener('resize',updatePrintingStripScroll);};
  },[printingLang,cardPrintings,updatePrintingStripScroll]);
  const handleSelectPrinting=(printingId:string)=>{
    const chosen=cardPrintings.find(p=>p.id===printingId);
    if(!chosen||!configuringCard)return;
    setItemInstance('');
    setItemQuantity(1);
    setItemCondition('NM');
    setItemProductType('RAW');
    if(!itemPriceEdited.current)setItemPrice('');
    setSelectedPrintingId(chosen.id);
    setConfiguringCard(prev=>prev?printingToCard(prev,chosen):prev);
  };
  const includeTcg=marketCategory==='tcg'||marketCategory==='mixed';
  const includeOther=marketCategory==='other'||marketCategory==='mixed';
  const includeOnePiece=includeTcg&&(gameSlug==='one-piece'||gameSlug==='all');
  const includePokemon=includeTcg&&(gameSlug==='pokemon'||gameSlug==='all');
  const visible=useMemo(()=>{
    const term=query.trim().toLowerCase();
    const matches=listings.filter(listing=>{
      const card=listing.card??cardFor(listing.printingId);
      const printing=printings.find(item=>item.id===listing.printingId);
      const cardLanguage=listing.language??printing?.language??'EN';
      const cardName=card?.name??listing.title;
      const cardCode=card?.code??'';
      const listingItems=listing.items?.length?listing.items:[{printingId:listing.printingId,quantity:listing.quantity}];
      const matchesTrade = tradeTypes.includes((listing.type || 'WTS') as 'WTS'|'WTB'|'WTA');
      const matchesSearch = !term || [listing.title,cardName,cardCode].some(value=>value.toLowerCase().includes(term));
      const matchesInitial = !initialCards.length || (card && initialCards.includes(card.id));
      const hasSelectedGeneral=includeOther&&listingItems.some(item=>item.generalProduct&&(!otherCategories.length||otherCategories.includes(item.generalProduct.category as GeneralMarketCategory)));
      const hasSelectedTcg=includeTcg&&listingItems.some(item=>{
        if(item.generalProduct)return false;
        const itemCard=(item.card??(listing.items?.length?undefined:listing.card)) as MarketCard|undefined;
        const itemGame=itemCard?.gameSlug??(/^PK-/i.test(itemCard?.code??'')?'pokemon':'one-piece');
        if(itemGame==='pokemon'&&!includePokemon||itemGame==='one-piece'&&!includeOnePiece)return false;
        const itemLanguage=itemCard?.language??cardLanguage;
        if(lang!=='all'&&itemLanguage!==lang)return false;
        const selectedTypes=itemGame==='pokemon'?pokemonItemTypes:onePieceItemTypes;
        if(!selectedTypes.length)return true;
        const itemType=item.sealedProductId?sealedProductById(item.sealedProductId)?.kind:item.productType==='GRADED'?'GRADED':'RAW';
        return selectedTypes.includes(itemType??'');
      });
      const matchesCategory=hasSelectedGeneral||hasSelectedTcg;
      return matchesCategory&&matchesTrade&&matchesSearch&&matchesInitial;
    });
    if (sort === 'price_asc') return [...matches].sort((a,b)=>a.amount-b.amount);
    if (sort === 'price_desc') return [...matches].sort((a,b)=>b.amount-a.amount);
    return matches;
  },[initialCards,lang,listings,marketCategory,includeOther,includeTcg,includeOnePiece,includePokemon,otherCategories,onePieceItemTypes,pokemonItemTypes,query,sort,tradeTypes]);
  const categoryListings=useMemo(()=>listings.filter(listing=>{
    const items=listing.items?.length?listing.items:[{printingId:listing.printingId,quantity:listing.quantity}];
    return includeOther&&items.some(item=>Boolean(item.generalProduct))||includeTcg&&items.some(item=>!item.generalProduct);
  }),[listings,marketCategory,includeOther,includeTcg]);
  const printingFilter=searchParams.get('printing')??'';
  const publicSetFilter=searchParams.get('set')??'';
  const publicNumberFilter=searchParams.get('number')??'';
  const publicLanguageFilter=searchParams.get('lang')??'';
  const displayListings=useMemo(()=>{
    const scopeFiltered=tradeScopeFilter==='all'
      ?visible
      :tradeScopeFilter==='ID_ONLY'
        ?visible.filter(listing=>(listing.tradeScope??'ID_ONLY')!=='GLOBAL_ONLY')
        :visible.filter(listing=>listing.tradeScope==='GLOBAL_ONLY'||listing.tradeScope==='BOTH');
    if(printingFilter)return scopeFiltered.filter(listing=>listing.printingId===printingFilter||listing.items?.some(item=>item.printingId===printingFilter));
    if(publicSetFilter&&publicNumberFilter){
      const normalize=(value:string)=>value.replace(/[-_\s]/g,'').toUpperCase();
      const number=(value:string|undefined)=>String(value??'').replace(/_p\d+$/i,'').split(/[-/]/).filter(Boolean).at(-1)?.replace(/^0+(?=\d)/,'').toUpperCase()??'';
      return scopeFiltered.filter(listing=>[listing.card,...(listing.items??[]).map(item=>item.card)].some(card=>{const pokemonCard=card as MarketCard|undefined;return Boolean(pokemonCard&&(pokemonCard.gameSlug==='pokemon'||/^PK-/i.test(pokemonCard.code))&&normalize(pokemonCard.setCode??'')===normalize(publicSetFilter)&&number(pokemonCard.printingCode)===number(publicNumberFilter)&&(!publicLanguageFilter||pokemonCard.language===publicLanguageFilter))}));
    }
    return scopeFiltered;
  },[visible,tradeScopeFilter,printingFilter,publicSetFilter,publicNumberFilter,publicLanguageFilter]);
  const captureFeedPositions=()=>{
    const list=feedListRef.current;
    if(list&&typeof window!=='undefined'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      previousFeedPositions.current=new Map(Array.from(list.querySelectorAll<HTMLElement>('[data-listing-id]')).map(row=>[row.dataset.listingId??'',{left:row.getBoundingClientRect().left,top:row.getBoundingClientRect().top}]));
    }
  };
  const triggerFeedMotion=()=>setFilterMotionKey(current=>current===0?1:0);
  const changeSort=(next:'newest'|'price_asc'|'price_desc')=>{
    if(next===sort)return;
    captureFeedPositions();
    triggerFeedMotion();
    setSort(next);
  };
  const changeLanguage=(next:'all'|'EN'|'JP'|'ID')=>{if(next===lang)return;captureFeedPositions();triggerFeedMotion();setLang(next)};
  const toggleTradeType=(target:'WTS'|'WTB'|'WTA')=>{
    if(tradeTypes.includes(target)&&tradeTypes.length<=1)return;
    captureFeedPositions();
    triggerFeedMotion();
    setTradeTypes(current=>current.includes(target)?current.filter(item=>item!==target):[...current,target]);
  };
  useEffect(()=>{
    const previous=previousFeedPositions.current;
    if(!previous)return;
    previousFeedPositions.current=null;
    const frame=window.requestAnimationFrame(()=>{
      const list=feedListRef.current;
      if(!list)return;
      for(const row of list.querySelectorAll<HTMLElement>('[data-listing-id]')){
        const before=previous.get(row.dataset.listingId??'');
        if(!before){row.animate([{opacity:.72,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:180,easing:'cubic-bezier(.2,0,0,1)'});continue;}
        const after=row.getBoundingClientRect();
        const x=before.left-after.left;
        const y=before.top-after.top;
        if(Math.abs(x)+Math.abs(y)<2)continue;
        row.animate([{transform:`translate(${x}px, ${y}px)`},{transform:'translate(0, 0)'}],{duration:220,easing:'cubic-bezier(.2,0,0,1)'});
      }
    });
    return()=>window.cancelAnimationFrame(frame);
  },[sort,lang,tradeTypes]);
  const tradeCounts = useMemo(() => {
    const wts = listings.filter(l => l.type === 'WTS').length;
    const wtb = listings.filter(l => l.type === 'WTB').length;
    const wta = listings.filter(l => l.type === 'WTA').length;
    return { all: listings.length, wts, wtb, wta };
  }, [listings]);
  const signInToContinue=()=>{
    if(accountLoading){
      toast.message(locale==='ID'?'Memeriksa akun Anda...':'Checking your account...');
      return false;
    }
    if(data)return true;
    window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));
    setOpen(false);
    setDirectSellLoading(false);
    return false;
  };
  function beginListing(type:'WTS'|'WTB'|'WTA'='WTS'){
    setSealedMode(false);
    setComposerProduct(undefined);
    configLoadVersion.current++;
    if(!signInToContinue())return false;
    setListingType(type);
    setProfileQuickTab('account');
    setBundleCards([]);
    setBundleProducts([]);
    setConfiguringCard(null);
    setCardSearch('');
    setCardPrintings([]);
    setSaveError('');
    setListingPrice('');
    setCardOpenBid('');
    setAuctionBuyNowPrice('');
    setAuctionBundleMode('separate');
    setEditingBundleCard(false);
    setListingNegotiable(true);
    setListingTitle('');
    setIsAddingAnother(false);
    setSearchSource('catalog');
    setListingGameScope(gameSlug);
    setBenchmarkMultiplier(100);
    const savedCity=type==='WTB'?buyerCity:(window.localStorage.getItem('vivreplay-seller-city')||'Jakarta');
    setListingCity(savedCity);
    setOpen(true);
    return true;
  }
  useEffect(()=>{
    const openSellListing=(event:Event)=>{setAccountPanel(null);setQuickPanel(null);const type=(event as CustomEvent<'WTS'|'WTB'|'WTA'>).detail;beginListing(type==='WTB'?'WTB':type==='WTA'?'WTA':'WTS')};
    window.addEventListener('vivreplay:open-sell-listing',openSellListing);
    return()=>window.removeEventListener('vivreplay:open-sell-listing',openSellListing);
  },[data,accountLoading,locale,buyerCity]);
  function sellCard(card:Card){
    if(!signInToContinue())return;
    setSealedMode(false);
    setComposerProduct(undefined);
    setListingType('WTS');
    setListingGameScope((card as MarketCard).gameSlug??gameSlug);
    setBundleCards([]);
    setBundleProducts([]);
    setCardSearch(card.name);
    setSaveError('');
    setListingTitle(card.name);
    setIsAddingAnother(false);
    setBenchmarkMultiplier(100);
    const savedCity=window.localStorage.getItem('vivreplay-seller-city')||'Jakarta';
    setListingCity(savedCity);
    loadCardForConfig(card);
    setDirectSellLoading(false);
    setOpen(true);
  }
  function requestCard(card:Card){
    if(!signInToContinue())return;
    setSealedMode(false);
    setComposerProduct(undefined);
    setListingType('WTB');
    setListingGameScope((card as MarketCard).gameSlug??gameSlug);
    setBundleCards([]);
    setBundleProducts([]);
    setCardSearch(card.name);
    setSaveError('');
    setListingTitle(card.name);
    setIsAddingAnother(false);
    setBenchmarkMultiplier(100);
    setListingCity(buyerCity);
    loadCardForConfig(card);
    setDirectSellLoading(false);
    setOpen(true);
  }
  function createProductListing(type:'WTS'|'WTB',product:SealedProduct){
    if(!beginListing(type))return;
    setComposerProduct(product);
    setSealedMode(true);
  }
  const sellPrinting=async(value:unknown)=>{
    const printingId=typeof value==='string'?value.trim():value&&typeof value==='object'&&'printingId' in value&&typeof value.printingId==='string'?value.printingId.trim():'';
    if(!printingId){toast.error(locale==='ID'?'Cetakan kartu tidak valid.':'This card printing could not be identified.');return;}
    if(accountLoading){toast.message(locale==='ID'?'Memeriksa akun Anda…':'Checking your account…');return;}
    if(!data){signInToContinue();return;}
    const readablePrinting=printingId.match(/^(.+)--(en|jp|kr|cn)$/i);
    const catalogCard=readablePrinting?undefined:cardFor(printingId);
    if(catalogCard){sellCard(catalogCard);return;}
    setDirectSellLoading(true);
    setOpen(true);
    try{
      const response=await fetch(`/api/cards/printing/${encodeURIComponent(readablePrinting?`${readablePrinting[1]}--${readablePrinting[2]}`:printingId)}`,{cache:'no-store'});
      const printing=await response.json() as {id:string;code:string;name:string;color:string;cardType:Card['type'];cost:number;power:number;effect:string;imageUrl:string|null;rarity:string|null;setCode:string|null;language:string;printingCode?:string|null;variant?:string|null;objectKey?:string|null};
      if(!response.ok){setDirectSellLoading(false);toast.error(locale==='ID'?'Cetakan kartu tidak ditemukan.':'Card printing could not be found.');return;}
      const cardObj:Card={id:printing.id,code:printing.code,name:displayCardName(printing.name,printing.code),color:printing.color,type:printing.cardType,cost:printing.cost,power:printing.power,rarity:printing.rarity??'',art:0,effect:printing.effect,imageUrl:printing.imageUrl??undefined,imageSource:'external',setCode:printing.setCode??undefined,language:printing.language,printingCode:printing.printingCode??undefined,variant:printing.variant??undefined,assetPath:printing.objectKey??undefined};
      sellCard(cardObj);
    }catch{
      setDirectSellLoading(false);
      toast.error(locale==='ID'?'Cetakan kartu gagal dimuat.':'Could not load this card printing.');
    }
  };
  useEffect(()=>{
    if(!modalOnly)return;
    const onSell=(event:Event)=>{const detail=(event as CustomEvent<unknown>).detail;const printingId=typeof detail==='string'?detail.trim():detail&&typeof detail==='object'&&'printingId' in detail&&typeof detail.printingId==='string'?detail.printingId.trim():'';if(printingId){if(accountLoading)queuedSellPrinting.current=printingId;else void sellPrinting(printingId)}};
    window.addEventListener('vivreplay:open-sell-printing',onSell);
    return()=>window.removeEventListener('vivreplay:open-sell-printing',onSell);
  },[modalOnly,accountLoading,sellPrinting]);
  useEffect(()=>{
    if(!modalOnly||initialSellHandled.current)return;
    if(initialSellPrinting){
      initialSellHandled.current=true;
      if(accountLoading)queuedSellPrinting.current=initialSellPrinting;
      else void sellPrinting(initialSellPrinting);
      return;
    }
    if(initialSellType&&!accountLoading){
      initialSellHandled.current=true;
      beginListing(initialSellType);
    }
  },[modalOnly,initialSellPrinting,initialSellType,accountLoading,beginListing,sellPrinting]);
  useEffect(()=>{
    if(!modalOnly||!queuedSellPrinting.current||accountLoading)return;
    const printingId=queuedSellPrinting.current;
    queuedSellPrinting.current='';
    void sellPrinting(printingId);
  },[modalOnly,accountLoading,sellPrinting]);
  const addToVault=(card:Card)=>{
    if(accountLoading){toast.message(locale==='ID'?'Memeriksa akun Anda...':'Checking your account...');return;}
    setMarketVaultCard(card);
    setMarketVaultOpen(true);
  };
  useEffect(()=>{setItemPhotoIds([])},[configuringCard?.id]);
  async function uploadCardPhotos(files:FileList|null){
    if(!files?.length)return;
    const remaining=6-itemPhotoIds.length;
    const selected=Array.from(files).slice(0,remaining);
    if(!selected.length)return;
    setItemPhotoUploading(true);
    try{
      const added:string[]=[];
      for(const file of selected){
        const form=new FormData();
        form.set('photo',file);
        const response=await fetch('/api/market/product-photos',{method:'POST',body:form});
        const result=await response.json() as {error?:string;id?:string};
        if(!response.ok||!result.id)throw new Error(result.error||(locale==='ID'?'Gagal mengunggah foto.':'Photo upload failed.'));
        added.push(result.id);
      }
      setItemPhotoIds(current=>[...current,...added]);
    }catch(cause){
      toast.error(cause instanceof Error?cause.message:(locale==='ID'?'Gagal mengunggah foto.':'Photo upload failed.'));
    }finally{
      setItemPhotoUploading(false);
    }
  }
  const syncBundleTotals=(nextCards:typeof bundleCards,nextProducts:typeof bundleProducts)=>{
    if(listingType==='WTA'){
      if(nextCards.length===1&&nextCards[0].auction){
        const a=nextCards[0].auction;
        setListingPrice(String(a.startingBid));
        setAuctionBuyNowPrice(a.buyNowPrice?String(a.buyNowPrice):'');
        setAuctionIncrement(String(a.minIncrement));
        setAuctionDurationMode(a.durationMode);
        setAuctionFixedMode(a.fixedMode);
        setAuctionFixedHours(a.fixedHours);
        setAuctionFixedEndsAt(a.fixedEndsAt);
        return;
      }
      const openSum=nextCards.reduce((sum,it)=>sum+((it.auction?.startingBid??it.unitAmount)*it.quantity),0);
      const binSum=nextCards.reduce((sum,it)=>sum+((it.auction?.buyNowPrice??0)*it.quantity),0);
      setListingPrice(openSum>0?String(openSum):'');
      setAuctionBuyNowPrice(binSum>openSum?String(binSum):'');
      return;
    }
    const sumTotal=nextCards.reduce((sum,it)=>sum+(it.unitAmount*it.quantity),0)+nextProducts.reduce((sum,item)=>sum+item.unitAmount*item.quantity,0);
    setListingPrice(String(sumTotal));
  };
  const addConfiguredCardToBundle=()=>{
    if(!activeCardObj||!selectedPrintingId)return;
    if(listingType==='WTA'){
      const open=Math.round(Number(cardOpenBid));
      const bin=auctionBuyNowPrice?Math.round(Number(auctionBuyNowPrice)):null;
      if(!Number.isFinite(open)||open<1000){toast.error(locale==='ID'?'Open Bid minimal Rp 1.000.':'Open Bid must be at least Rp 1,000.');return;}
      if(bin!==null&&bin<=open){toast.error(locale==='ID'?'Harga Buy Out harus lebih tinggi dari Open Bid.':'Buy Out price must be higher than the Open Bid.');return;}
    }
    const identity=marketCardIdentity(activeCardObj);
    const alreadySelected=bundleCards.filter(item=>marketCardIdentity(item.card)===identity).reduce((sum,item)=>sum+item.quantity,0);
    const cardTypeCount=new Set(bundleCards.map(item=>marketCardIdentity(item.card))).size;
    if(alreadySelected>=listingLimits.maxCopiesPerCard){toast.error(listingLimitMessage('too-many-copies-of-card',locale,listingLimits));return;}
    if(!bundleCards.some(item=>marketCardIdentity(item.card)===identity)&&cardTypeCount>=listingLimits.maxCardTypes){toast.error(listingLimitMessage('too-many-types',locale,listingLimits));return;}
    const remaining=Math.min(listingLimits.maxCopiesPerCard-alreadySelected,listingLimits.maxListingCopies-bundleCards.reduce((sum,item)=>sum+item.quantity,0));
    if(remaining<1){toast.error(listingLimitMessage('too-many-copies',locale,listingLimits));return;}
    const chosenPrinting=cardPrintings.find(p=>p.id===selectedPrintingId)||{
      id:activeCardObj.id,
      language:activeCardObj.language??'EN',
      variant:activeCardObj.variant??null,
      printing_code:activeCardObj.printingCode??activeCardObj.code,
      card_image_url:activeCardObj.imageUrl??null,
      rarity:activeCardObj.rarity,
      set_code:activeCardObj.setCode,
    };
    const matchedCopy=(listingType==='WTS'||listingType==='WTA')?selectedPrintingCopy(ownedCopiesForConfig,selectedPrintingId,itemInstance):undefined;
    if((listingType==='WTS'||listingType==='WTA')&&!matchedCopy&&(data?.collection??[]).some(copy=>copy.printingId===selectedPrintingId)){
      toast.error(locale==='ID'?'Salinan kartu ini sudah terpakai di listing atau paket ini.':'These copies are already reserved by a listing or this bundle.');return;
    }
    const matchedInstance=matchedCopy?.id;
    const productType=listingType==='WTB'?itemProductType:(matchedCopy?.type??'RAW');
    const newItem:ListingBundleCard={
      id:crypto.randomUUID(),
      card:activeCardObj,
      printing:chosenPrinting,
      instanceId:(listingType==='WTS'||listingType==='WTA')?matchedInstance:undefined,
      quantity:productType==='GRADED'?1:matchedCopy?Math.min(itemQuantity,matchedCopy.quantity,remaining):Math.min(itemQuantity,remaining),
      condition:productType==='GRADED'?'':(listingType==='WTS'||listingType==='WTA')?(matchedCopy?.condition??itemCondition):itemCondition,
      productType,
      gradingCompany:productType==='GRADED'?(listingType==='WTB'?wantedGradingCompany:matchedCopy?.provider??undefined):undefined,
      grade:productType==='GRADED'?(listingType==='WTB'?wantedGrade:matchedCopy?.grade??undefined):undefined,
      certification:productType==='GRADED'&&(listingType==='WTS'||listingType==='WTA')?matchedCopy?.certification??undefined:undefined,
      slabLabelStyle:productType==='GRADED'?(matchedCopy?.subgrades?.__labelStyle==='clear'?'clear':'standard'):undefined,
      photoIds:(listingType==='WTS'||listingType==='WTA')&&itemPhotoIds.length?itemPhotoIds:undefined,
      unitAmount:listingType==='WTA'?(Math.round(Number(cardOpenBid))||0):(Number(itemPrice)||0),
      availableQuantity:(listingType==='WTS'||listingType==='WTA')?(matchedCopy?.quantity||listingLimits.maxCopiesPerCard):listingLimits.maxCopiesPerCard,
      ...(listingType==='WTA'?{auction:{
        startingBid:Math.round(Number(cardOpenBid))||1000,
        buyNowPrice:auctionBuyNowPrice?Math.round(Number(auctionBuyNowPrice)):null,
        minIncrement:Math.max(1000,Math.round(Number(auctionIncrement))||10000),
        durationMode:auctionDurationMode,
        fixedMode:auctionFixedMode,
        fixedHours:auctionFixedHours,
        fixedEndsAt:auctionFixedEndsAt,
      }}:{}),
    };
    setBundleCards(prev=>{
      const next=[...prev,newItem];
      if(next.length===1){
        const cardTitle=next[0].quantity>1?`${next[0].card.name} ×${next[0].quantity}`:next[0].card.name;
        setListingTitle(bundleProducts.length?`${next[0].card.name} bundle`:cardTitle);
      }else{
        setListingTitle(`${next.slice(0,2).map(c=>c.card.name).join(' + ')}${next.length>2?` +${next.length-2}`:''} Bundle`);
      }
      syncBundleTotals(next,bundleProducts);
      return next;
    });
    setConfiguringCard(null);
    setItemPhotoIds([]);
    setIsAddingAnother(false);
    setEditingBundleCard(false);
  };
  const handlePublishListing=async(event:React.FormEvent)=>{
    event.preventDefault();
    if(bundleCards.length===0&&bundleProducts.length===0)return;
    const limitViolation=marketListingLimit(bundleCards,listingLimits);
    if(limitViolation){setSaveError(listingLimitMessage(limitViolation,locale,listingLimits));return;}
    if(listingType==='WTB'&&!buyerCity){
      setSaveError(locale==='ID'?'Tambahkan alamat pengiriman sebelum mengirim permintaan.':'Add a delivery address before posting your request.');
      return;
    }
    if(listingType==='WTA'&&(bundleCards.length===1||auctionBundleMode==='lot')&&auctionBuyNowPrice&&Number(auctionBuyNowPrice)<=Number(listingPrice)){
      setSaveError(locale==='ID'?'Harga Buy Out harus lebih tinggi dari Open Bid.':'Buy Out price must be higher than the Open Bid.');
      setBusy(false);
      return;
    }
    setSaveError('');
    const missingVaultItem=(listingType==='WTS'||listingType==='WTA')?bundleCards.find(it=>!it.instanceId):undefined;
    if(missingVaultItem){
      setCollectionCardTarget(missingVaultItem);
      setCollectionOpen(true);
      setBusy(false);
      return;
    }
    setBusy(true);
    try{
      if(listingType==='WTA'&&auctionBundleMode==='separate'&&bundleCards.length>1){
        let firstResult:{id:string;expiresAt?:string;item:ListingBundleCard}|null=null;
        for(const item of bundleCards){
          const cfg=item.auction??{startingBid:item.unitAmount||1000,buyNowPrice:null,minIncrement:10000,durationMode:'ROLLING_24H' as const,fixedMode:'preset' as const,fixedHours:'48',fixedEndsAt:''};
          const cardTitle=item.quantity>1?`${item.card.name} ×${item.quantity}`:item.card.name;
          const parsedIntlFee=intlShippingFee.trim()?Math.round(Number(intlShippingFee)*(listingCurrency==='USD'?100:1)):null;
          const res=await fetch('/api/listings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
            instanceId:item.instanceId,
            title:cardTitle,
            amount:cfg.startingBid,
            currency:listingCurrency,
            tradeScope:listingTradeScope,
            intlShippingFee:listingTradeScope==='ID_ONLY'?null:parsedIntlFee,
            intlShippingNote:listingTradeScope==='ID_ONLY'?null:(intlShippingNote.trim()||null),
            quantity:item.quantity,
            city:listingCity||'Jakarta',
            type:'WTA',
            negotiable:false,
            auction:{
              startingBid:cfg.startingBid,
              buyNowPrice:cfg.buyNowPrice,
              minIncrement:cfg.minIncrement,
              durationMode:cfg.durationMode,
              ...(auctionStartMode==='scheduled'&&auctionStartsAt?{startsAt:new Date(auctionStartsAt).toISOString()}:{}),
              ...(cfg.durationMode==='FIXED'?(cfg.fixedMode==='custom'&&cfg.fixedEndsAt?{fixedEndsAt:new Date(cfg.fixedEndsAt).toISOString()}:{fixedHours:Math.min(168,Math.max(1,Number(cfg.fixedHours)||48))}):{}),
            },
            items:[{
              instanceId:item.instanceId,
              printingId:item.printing.id,
              quantity:item.quantity,
              ...(item.productType==='RAW'?{condition:item.condition}:{}),
              productType:item.productType,
              gradingCompany:item.gradingCompany,
              grade:item.grade,
              certification:item.certification,
              slabLabelStyle:item.slabLabelStyle,
              ...(item.photoIds?.length?{photoIds:item.photoIds}:{}),
              unitAmount:cfg.startingBid,
            }],
          })});
          const body=await res.json() as {error?:string;id?:string;expiresAt?:string};
          if(!res.ok||!body.id)throw new Error(body.error??'Listing could not be published.');
          if(!firstResult)firstResult={id:body.id,expiresAt:body.expiresAt,item};
        }
        await refresh();
        await refreshAccount();
        setOpen(false);
        if(firstResult){
          setPublishedShare({id:firstResult.id,type:'WTA',title:firstResult.item.card.name,price:firstResult.item.auction?.startingBid??firstResult.item.unitAmount,cards:[firstResult.item],productUnits:0,seller:String(data?.profile?.display_name??''),city:listingCity,expiresAt:firstResult.expiresAt,timeZone:typeof data?.profile?.timezone==='string'?data.profile.timezone:undefined});
        }
        setBundleCards([]);
        setBundleProducts([]);
        toast.success(locale==='ID'?`${bundleCards.length} lelang berhasil dipublikasikan!`:`${bundleCards.length} auctions published!`);
        return;
      }
      const totalQty=bundleCards.reduce((sum,it)=>sum+it.quantity,0)+bundleProducts.reduce((sum,it)=>sum+it.quantity,0);
      const primary=bundleCards[0];
      const firstProduct=bundleProducts[0];
      const listingName=primary?.card.name??firstProduct?.title??'Bundle';
      const isMultiSlotAuction=listingType==='WTA'&&auctionBundleMode==='multi'&&bundleCards.length>1;
      const multiSlotEntries=isMultiSlotAuction?bundleCards.map((item,idx)=>{
        const cfg=item.auction??{startingBid:item.unitAmount||1000,buyNowPrice:null,minIncrement:10000,durationMode:'ROLLING_24H' as const,fixedMode:'preset' as const,fixedHours:'48',fixedEndsAt:''};
        const dupCount=bundleCards.filter((other,otherIdx)=>otherIdx<idx&&other.printing.id===item.printing.id).length;
        const itemKey=dupCount>0?`${item.printing.id}:${idx}`:item.printing.id;
        return {item,cfg,itemKey};
      }):[];
      const effectiveAmount=isMultiSlotAuction?Math.min(...multiSlotEntries.map(e=>e.cfg.startingBid)):Number(listingPrice);
      const parsedIntlFee=intlShippingFee.trim()?Math.round(Number(intlShippingFee)*(listingCurrency==='USD'?100:1)):null;
      const response=await fetch('/api/listings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
        instanceId:primary?.instanceId,
        title:listingTitle||listingName,
        amount:effectiveAmount,
        currency:listingCurrency,
        tradeScope:listingTradeScope,
        intlShippingFee:listingTradeScope==='ID_ONLY'?null:parsedIntlFee,
        intlShippingNote:listingTradeScope==='ID_ONLY'?null:(intlShippingNote.trim()||null),
        quantity:totalQty,
        city:listingType==='WTB'?buyerCity:(listingCity||'Jakarta'),
        type:listingType,
        negotiable:listingType==='WTA'?false:listingNegotiable,
        sellerCoversBuyerFee:listingType==='WTS'?sellerCoversBuyerFee:false,
        ...(isMultiSlotAuction
          ?{auctions:multiSlotEntries.map(({cfg,itemKey})=>({
              itemKey,
              startingBid:cfg.startingBid,
              buyNowPrice:cfg.buyNowPrice,
              minIncrement:cfg.minIncrement,
              durationMode:cfg.durationMode,
              ...(auctionStartMode==='scheduled'&&auctionStartsAt?{startsAt:new Date(auctionStartsAt).toISOString()}:{}),
              ...(cfg.durationMode==='FIXED'?(cfg.fixedMode==='custom'&&cfg.fixedEndsAt?{fixedEndsAt:new Date(cfg.fixedEndsAt).toISOString()}:{fixedHours:Math.min(168,Math.max(1,Number(cfg.fixedHours)||48))}):{}),
            }))}
          :listingType==='WTA'?{auction:{startingBid:Number(listingPrice),buyNowPrice:auctionBuyNowPrice?Number(auctionBuyNowPrice):null,minIncrement:Math.max(100,Number(auctionIncrement)||10000),durationMode:auctionDurationMode,...(auctionStartMode==='scheduled'&&auctionStartsAt?{startsAt:new Date(auctionStartsAt).toISOString()}:{}),...(auctionDurationMode==='FIXED'?(auctionFixedMode==='custom'&&auctionFixedEndsAt?{fixedEndsAt:new Date(auctionFixedEndsAt).toISOString()}:{fixedHours:Math.min(168,Math.max(1,Number(auctionFixedHours)||48))}):{})}}:{}),
        items:[...bundleCards.map((item,idx)=>({
          instanceId:item.instanceId,
          printingId:item.printing.id,
          ...(isMultiSlotAuction?{itemKey:multiSlotEntries[idx]?.itemKey}:{}),
          quantity:item.quantity,
          ...(item.productType==='RAW'?{condition:item.condition}:{}),
          productType:item.productType,
          gradingCompany:item.gradingCompany,
          grade:item.grade,
          certification:item.certification,
          slabLabelStyle:item.slabLabelStyle,
          ...(item.photoIds?.length?{photoIds:item.photoIds}:{}),
          unitAmount:isMultiSlotAuction?(multiSlotEntries[idx]?.cfg.startingBid??item.unitAmount):item.unitAmount,
        })),...bundleProducts.map(item=>({
          productType:item.productType,
          productId:item.productId,
          printingId:item.productId??item.id,
          sealedProductId:item.productType==='SEALED'?item.productId:undefined,
          quantity:item.quantity,
          unitAmount:item.unitAmount,
          condition:item.condition,
          notes:item.notes,
          photoIds:item.photoIds,
          parcel:item.parcel,
          name:item.title,
          generalProduct:item.generalProduct,
          catalogProduct:item.catalogProduct,
        }))],
      })});
      const result=await response.json() as {error?:string;id?:string;expiresAt?:string};
      if(!response.ok)throw new Error(result.error??'Listing could not be published.');
      await refresh();
      await refreshAccount();
      setOpen(false);
      if(result.id){
        if(primary||firstProduct)setPublishedShare({id:result.id,type:listingType,title:listingTitle||listingName,price:Number(listingPrice),cards:[...bundleCards],productUnits:totalProductQuantity,seller:String(data?.profile?.display_name??''),city:listingType==='WTB'?buyerCity:listingCity,expiresAt:result.expiresAt,timeZone:typeof data?.profile?.timezone==='string'?data.profile.timezone:undefined});
        setBundleCards([]);
        setBundleProducts([]);
        toast.success(locale==='ID'?'Listing berhasil dipublikasikan':'Listing published');
      }
    }catch(cause){
      setSaveError((cause as Error).message);
    }finally{
      setBusy(false);
    }
  };
  const afterVaultSave=async()=>{
    await refreshAccount();
    setCollectionOpen(false);
    try{
      const fresh=await api<AccountState>('/api/state');
      if(collectionCardTarget&&fresh?.collection){
        const match=fresh.collection.find(it=>it.printingId===collectionCardTarget.printing.id);
        if(match){
          setBundleCards(prev=>prev.map(c=>c.id===collectionCardTarget.id?{...c,instanceId:match.id}:c));
        }
      }
    }catch{}
    setCollectionCardTarget(null);
  };
  const totalBundleQuantity=bundleCards.reduce((sum,c)=>sum+c.quantity,0);
  const totalProductQuantity=bundleProducts.reduce((sum,item)=>sum+item.quantity,0);
  const hasBundleItems=bundleCards.length+bundleProducts.length>0;
  const totalCalculatedUnitSum=bundleCards.reduce((sum,c)=>sum+(c.unitAmount*c.quantity),0)+bundleProducts.reduce((sum,item)=>sum+(item.unitAmount*item.quantity),0);
  const listingFeePercent=liveListingFeePercent??(String(data?.profile?.tier??'free').toLowerCase()==='pro'?LISTING_POLICIES.pro.commissionPercent:LISTING_POLICIES.free.commissionPercent);
  const enteredListingTotal=Math.max(0,Number(listingPrice)||0);
  const estimatedSellerFee=calculateSellerServiceFee(enteredListingTotal,listingFeePercent);
  const estimatedCoveredBuyerFee=listingType==='WTS'&&sellerCoversBuyerFee?calculateBuyerServiceFee(enteredListingTotal,LISTING_POLICIES.free.commissionPercent):0;
  const benchmarkSliderMin=benchmarkMultiplier<50?Math.max(0,Math.floor(benchmarkMultiplier/50)*50):50;
  const benchmarkSliderMax=benchmarkMultiplier>150?Math.ceil(benchmarkMultiplier/50)*50:150;
  const benchmarkSliderStep=1;
  const benchmarkMultiplierLabel=benchmarkMultiplier<1?`${benchmarkMultiplier.toFixed(2)}%`:`${Number(benchmarkMultiplier.toFixed(1))}%`;
  return (
    <main className={`market-feed-page${modalOnly?' market-sell-modal-host':''}`}>
      <h1 className="market-page-title">Market</h1>
      {!modalOnly&&<MarketStoreNav
        showPromo={false}
        queryValue={query}
        onQueryChange={setQuery}
        searchPlaceholder={feedScope==='cards'?(locale==='ID'?'Cari kartu atau produk...':'Search cards or products...'):(locale==='ID'?'Cari listing di Market...':'Search market listings...')}
        searchAriaLabel={feedScope==='cards'?(locale==='ID'?'Cari kartu atau produk':'Search cards or products'):(locale==='ID'?'Cari listing di Market':'Search market listings')}
        onSearchSubmit={()=>{}}
        onCreateListing={type=>beginListing(type)}
      />}
      <div className="market-feed-shell">
        {printingFilter&&<div className="market-feed-note">{locale==='ID'?'Menampilkan cetakan yang dipilih':'Showing the selected printing'} <Link href="/market">{locale==='ID'?'Lihat semua listing':'View all listings'}</Link></div>}
        {initialCards.length>0&&(
          <div className="market-feed-note">
            {locale==='ID'?'Menampilkan kartu yang belum ada di deck Anda.':'Showing cards missing from your deck.'}{' '}
            <Link href="/market">{locale==='ID'?'Jelajahi seluruh Market':'Browse the whole market'}</Link>
          </div>
        )}
        <div className="market-feed-tabs">
          <div className="market-feed-tabs-main">
            <div className="market-game-feed-controls">
              {!modalOnly&&<nav className="market-game-switch market-scope-switch" aria-label={locale==='ID'?'Pilih kategori Market':'Market categories'}>
                <MarketScopePicker label="One Piece" logo={GAME_LOGOS['one-piece']} active={includeOnePiece} selected={onePieceItemTypes} locale={locale} onToggleScope={()=>toggleGame('one-piece')} onClear={()=>setOnePieceItemTypes([])} onToggleOption={value=>setOnePieceItemTypes(current=>current.includes(value)?current.filter(item=>item!==value):[...current,value])} options={[{value:'RAW',label:locale==='ID'?'Kartu mentah':'Raw cards'},{value:'GRADED',label:locale==='ID'?'Slab graded':'Graded slabs'},...Object.entries(sealedProductKinds).filter(([kind])=>sealedProducts.some(product=>product.kind===kind)).map(([value,label])=>({value,label}))]}/>
                <MarketScopePicker label="Pokémon" logo={GAME_LOGOS.pokemon} active={includePokemon} selected={pokemonItemTypes} locale={locale} onToggleScope={()=>toggleGame('pokemon')} onClear={()=>setPokemonItemTypes([])} onToggleOption={value=>setPokemonItemTypes(current=>current.includes(value)?current.filter(item=>item!==value):[...current,value])} options={[{value:'RAW',label:locale==='ID'?'Kartu mentah':'Raw cards'},{value:'GRADED',label:locale==='ID'?'Slab graded':'Graded slabs'}]}/>
                <MarketScopePicker label={locale==='ID'?'Lainnya':'Others'} active={includeOther} selected={otherCategories} locale={locale} onToggleScope={toggleOtherScope} onClear={()=>setOtherCategories([])} onToggleOption={value=>setOtherCategories(current=>current.includes(value as GeneralMarketCategory)?current.filter(item=>item!==value):[...current,value as GeneralMarketCategory])} options={Object.entries(generalMarketCategories).map(([value])=>({value,label:generalMarketCategoryLabel(value,locale)}))}/>
              </nav>}
              <nav className="market-scope-nav" aria-label={locale === 'ID' ? 'Pilihan feed market' : 'Market feed view'}>
              <button
                type="button"
                className={`market-scope-tab ${feedScope === 'listings' ? 'is-active' : ''}`}
                onClick={() => setFeedScope('listings')}
              >
                <Store size={16} />
                <span>{locale === 'ID' ? 'Listing' : 'Listings'}</span>
                <span className="market-tab-badge">{displayListings.length}</span>
              </button>
              {includeTcg&&<button
                type="button"
                className={`market-scope-tab ${feedScope === 'cards' ? 'is-active' : ''}`}
                onClick={() => setFeedScope('cards')}
              >
                <Cards size={16} />
                <span>{locale === 'ID' ? 'Katalog' : 'Catalog'}</span>
              </button>}
              </nav>
            </div>
            {/* <div className="market-feed-tabs-meta">
              <span className="market-feed-tabs-caption">
                {feedScope === 'listings'
                  ? (locale === 'ID' ? 'Penawaran langsung dari para kolektor' : 'Direct offers and buy requests from collectors')
              : (locale === 'ID' ? 'Database kartu resmi untuk mencari, membeli, atau menyimpan kartu' : 'Official card database to browse, sell, or collect')}
              </span>
            </div> */}
            <div className="market-view-toggle" aria-label={locale === 'ID' ? 'Tampilan listing' : 'Listing view'}>
              <button
                type="button"
                className={listingView === 'list' ? 'active' : ''}
                onClick={() => {if(listingView!=='list'){triggerFeedMotion();setListingView('list')}}}
                aria-label={locale === 'ID' ? 'Tampilan daftar' : 'List view'}
              >
                <List size={16} />
              </button>
              <button
                type="button"
                className={listingView === 'grid' ? 'active' : ''}
                onClick={() => {if(listingView!=='grid'){triggerFeedMotion();setListingView('grid')}}}
                aria-label={locale === 'ID' ? 'Tampilan kisi' : 'Grid view'}
              >
                <Grid size={16} />
              </button>
            </div>
          </div>
          {feedScope === 'listings' && (
            <div className="market-feed-tabs-sub">
              <div className="market-trade-chips" role="group" aria-label={locale === 'ID' ? 'Filter tipe penawaran' : 'Filter offer type'}>
                <button
                  type="button"
                  aria-pressed={tradeTypes.includes('WTS')}
                  className={`market-trade-chip ${tradeTypes.includes('WTS') ? 'is-active' : ''}`}
                  onClick={() => toggleTradeType('WTS')}
                >
                  <span className="market-trade-dot is-wts" aria-hidden="true" />
                  <span>{locale === 'ID' ? 'Dijual' : 'For sale'}</span>
                  <small>({tradeCounts.wts})</small>
                </button>
                <button
                  type="button"
                  aria-pressed={tradeTypes.includes('WTB')}
                  className={`market-trade-chip ${tradeTypes.includes('WTB') ? 'is-active' : ''}`}
                  onClick={() => toggleTradeType('WTB')}
                >
                  <span className="market-trade-dot is-wtb" aria-hidden="true" />
                  <span>{locale === 'ID' ? 'Membeli' : 'Buying'}</span>
                  <small>({tradeCounts.wtb})</small>
                </button>
                <button
                  type="button"
                  aria-pressed={tradeTypes.includes('WTA')}
                  className={`market-trade-chip ${tradeTypes.includes('WTA') ? 'is-active' : ''}`}
                  onClick={() => toggleTradeType('WTA')}
                >
                  <span className="market-trade-dot is-wta" aria-hidden="true" />
                  <span>{locale === 'ID' ? 'Lelang' : 'Auction'}</span>
                  <small>({tradeCounts.wta})</small>
                </button>
              </div>
              <div className="market-feed-filters">
                {/* Global region filter hidden while focusing on IDR market
                {Boolean(visitorCountry&&visitorCountry!=='ID')&&(
                  <label className="market-feed-filter-control">
                    <Picker
                      label={locale === 'ID' ? 'Wilayah' : 'Region'}
                      leadingIcon={<Globe size={16} weight="regular" />}
                      value={tradeScopeFilter}
                      onChange={v => { captureFeedPositions(); triggerFeedMotion(); setTradeScopeFilter(v as typeof tradeScopeFilter); }}
                      options={[
                        { value: 'all', label: locale === 'ID' ? 'Semua wilayah' : 'All regions' },
                        { value: 'ID_ONLY', label: locale === 'ID' ? 'Indonesia' : 'Indonesia' },
                        { value: 'GLOBAL', label: locale === 'ID' ? 'Internasional' : 'International' },
                      ]}
                    />
                  </label>
                )}
                */}
                {includeTcg&&(includeOnePiece||includePokemon)&&(
                  <label className="market-feed-filter-control">
                    <Picker
                      label={locale === 'ID' ? 'Bahasa listing' : 'Listing language'}
                      leadingIcon={<Translate size={16} weight="regular" />}
                      value={lang}
                      onChange={v => changeLanguage(v as typeof lang)}
                      options={[
                        { value: 'all', label: locale === 'ID' ? 'Semua bahasa' : 'All languages' },
                        { value: 'EN', label: 'EN' },
                        ...(gameSlug==='pokemon'?[{value:'ID',label:'ID'}]:[]),
                        { value: 'JP', label: 'JP' },
                      ]}
                    />
                  </label>
                )}
                <label className="market-feed-filter-control">
                  <Picker
                    label={locale === 'ID' ? 'Urutan listing' : 'Sort listings'}
                    leadingIcon={<ArrowsDownUp size={16} weight="regular" />}
                    value={sort}
                    onChange={v => changeSort(v as typeof sort)}
                    options={[
                      { value: 'newest', label: locale === 'ID' ? 'Terbaru' : 'Newest' },
                      { value: 'price_asc', label: locale === 'ID' ? 'Harga: terendah' : 'Price: low to high' },
                      { value: 'price_desc', label: locale === 'ID' ? 'Harga: tertinggi' : 'Price: high to low' },
                    ]}
                  />
                </label>
              </div>
            </div>
          )}
        </div>
        {error&&(
          <div className="error-text market-feed-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={()=>void refresh()}>{locale==='ID'?'Coba lagi':'Retry'}</button>
          </div>
        )}
        {feedScope === 'cards' ? (
          <>
            <MarketCardLookup
            value={query}
            listings={categoryListings}
            hideWhenEmpty={gameSlug!=='pokemon'&&query.trim().length>=2&&sealedProducts.some(product=>matchesSealedProductQuery(`${product.name} ${product.setCode} ${sealedProductKinds[product.kind]} ${product.edition}`,query))}
              gameSlug={gameSlug}
            onViewListings={(card) => {
              setQuery((card as MarketCard).gameSlug==='pokemon'?card.name:(card.code||card.name));
              setFeedScope('listings');
            }}
            onAddToVault={addToVault}
            onSell={sellCard}
            onBuy={requestCard}
            locale={locale}
          />
            <MarketProductLookup key={`${marketCategory}:${gameSlug}:${query}`} value={query} listings={categoryListings} locale={locale} onViewListings={name=>{setQuery(name);setFeedScope('listings')}} onCreateListing={createProductListing}/>
          </>
        ) : (
          <>
            <section ref={feedListRef} data-feed-motion={filterMotionKey??undefined} className={`market-feed-list is-${listingView}`} aria-label={locale==='ID'?'Daftar listing Market aktif':'Live Market listings'}>
              {displayListings.map(listing=>{
                const items=listing.items?.length?listing.items:[{printingId:listing.printingId,quantity:listing.quantity}];
                const generalCategories=[...new Set(items.map(item=>item.generalProduct?.category).filter((value):value is string=>Boolean(value)))];
                const isGeneralListing=generalCategories.length>0;
                const hasMarketProducts=items.some(item=>Boolean(item.sealedProductId||item.generalProduct));
                const hasCards=items.some(item=>!item.sealedProductId&&!item.generalProduct);
                const isMixedInventory=hasMarketProducts&&hasCards;
                const totalCards=items.reduce((total,item)=>total+(listing.isOwner?item.quantity:(item.availableQuantity??item.quantity)),0);
                const heldCards=items.reduce((total,item)=>total+(item.heldQuantity??0),0);
                const fullySold=listing.type==='WTS'&&listing.status==='SOLD';
                const fullyReserved=listing.type==='WTS'&&!fullySold&&totalCards===0;
                const stackEntries=items.map(item=>({...item,quantity:item.sold?Math.min(3,item.quantity):listing.isOwner?item.quantity:Math.min(3,(item.availableQuantity??item.quantity)+(item.soldQuantity??0))})).filter(item=>item.sold||item.quantity>0);
                const listingGames=new Set(items.filter(item=>!item.generalProduct).map(item=>{const card=(item.card??cardFor(item.printingId)) as MarketCard|undefined;return card?.gameSlug??(/^PK-/i.test(card?.code??'')?'pokemon':'one-piece')}));
                const listingGame:MarketGameScope|null=listingGames.size>1?'all':listingGames.has('pokemon')?'pokemon':listingGames.has('one-piece')?'one-piece':null;
                const firstCopies=stackEntries.map((item,itemIndex)=>({item,itemIndex,copyIndex:0})).slice(0,3);
                const extraCopies=stackEntries.flatMap((item,itemIndex)=>Array.from({length:Math.max(0,Math.min(3,item.quantity)-1)},(_,index)=>({item,itemIndex,copyIndex:index+1}))).slice(0,3-firstCopies.length);
                const visibleStack=[...firstCopies,...extraCopies];
                const content=(
                  <>
                    <div className={`market-feed-stack ${totalCards===1?'is-single':''}`} style={{'--stack-last-index':Math.max(0,visibleStack.length-1)} as CSSProperties}>
                      {visibleStack.map(({item,itemIndex,copyIndex},index)=>{
                        const stackCard=item.card??(itemIndex===0?listing.card:undefined)??cardFor(item.printingId);
                        if(!stackCard)return null;
                        const marketStackCard=stackCard as MarketCard;
                        const graded=item.productType==='GRADED';
                        const slabItem=graded?{id:item.instanceId??item.printingId,printingId:item.printingId,type:'GRADED',quantity:1,condition:'',provider:item.gradingCompany??null,grade:item.grade??null,certification:item.certification??null,subgrades:item.slabLabelStyle?{__labelStyle:item.slabLabelStyle}:null,visibility:'private',acquisitionAmount:0,currency:'IDR',language:item.language??marketStackCard.language,variant:marketStackCard.variant,printingCode:marketStackCard.printingCode,setCode:marketStackCard.setCode,rarity:marketStackCard.rarity,card:{...marketStackCard,gameSlug:marketStackCard.gameSlug??(/^PK-/i.test(marketStackCard.code)?'pokemon':'one-piece')}} as EnrichedCollectionItem:null;
                        return <div key={`${item.printingId}-${itemIndex}-${copyIndex}`} className={`market-feed-art${graded?' is-slab':''}${item.sold?' is-sold':''}`} style={{'--stack-index':index} as CSSProperties}>{graded&&slabItem?<VaultSlabCase item={slabItem} className="market-feed-slab-case">{item.photoUrls?.[0]?<img className="market-sealed-listing-photo market-item-real-photo" src={item.photoUrls[0]} alt={marketStackCard.name} loading="lazy"/>:<CardArt card={marketStackCard}/>}</VaultSlabCase>:item.photoUrls?.[0]?<img className="market-sealed-listing-photo market-item-real-photo" src={item.photoUrls[0]} alt={marketStackCard.name} loading="lazy"/>:<CardArt card={marketStackCard}/>}{(item.sold||Number(item.soldQuantity)>0)&&copyIndex===0&&<span className="market-feed-art-sold">{item.sold?locale==='ID'?'Baru terjual':'Just sold':locale==='ID'?`${Number(item.soldQuantity)} terjual`:`${Number(item.soldQuantity)} sold`}</span>}</div>;
                      })}
                      {totalCards>1&&<span className="market-feed-quantity" aria-label={`${totalCards} ${isMixedInventory?(locale==='ID'?'item':'items'):isGeneralListing?(locale==='ID'?'barang':'items'):hasMarketProducts?(locale==='ID'?'produk':'products'):(locale==='ID'?'kartu':'cards')}`}>{totalCards}</span>}
                    </div>
                    <div className="market-feed-copy">
                      <h2><span className="market-feed-title-text">{listing.title}</span>{listing.boostedUntil&&<span className="market-feed-featured-badge">{locale==='ID'?'Unggulan':'Featured'}</span>}{listing.sellerCoversBuyerFee&&<span className="market-feed-featured-badge" style={{background:'color-mix(in srgb, #2f9b67 16%, var(--surface))',color:'#20754a',borderColor:'color-mix(in srgb, #2f9b67 35%, transparent)'}}>{locale==='ID'?'0% Biaya Pembeli':'0% Buyer Fee'}</span>}{tradeScopeBadgeLabel(listing.tradeScope??'ID_ONLY',locale)&&<span className="market-feed-scope-badge" title={tradeScopeLabel(listing.tradeScope??'ID_ONLY',locale)}><Globe size={11} aria-hidden="true"/> {tradeScopeBadgeLabel(listing.tradeScope??'ID_ONLY',locale)}</span>}{marketCategory==='tcg'&&gameSlug==='all'&&listingGame&&<span className="market-feed-game-mark" title={listingGame==='all'?'Multiple games':listingGame==='pokemon'?'Pokémon':'One Piece'} aria-label={listingGame==='all'?'Multiple games':listingGame==='pokemon'?'Pokémon':'One Piece'}><MarketGameMark gameSlug={listingGame} compact/></span>}{(marketCategory==='other'||generalCategories.length>0)&&generalCategories.map(category=><span key={category} className="market-feed-category-mark">{generalMarketCategoryLabel(category,locale)}</span>)}</h2>
                      <small className="market-feed-meta">
                        <span className="market-feed-meta-primary"><span className="market-feed-meta-primary-line"><span className="market-feed-location"><MapPin size={11}/><span className="market-feed-location-name">{listing.city}</span></span>{listing.createdAt&&<><span className="market-feed-meta-separator" aria-hidden="true">|</span><span className="market-feed-meta-tail"><MarketTimestamp value={listing.createdAt}/><span className="market-feed-seller">{locale==='ID'?'oleh':'by'} {listing.sellerUsername?<Link href={`/players/${encodeURIComponent(listing.sellerUsername)}`} onClick={event=>event.stopPropagation()}>{listing.seller}</Link>:listing.seller}</span></span></>}</span></span>
                        {(listing.type==='WTS'||listing.type==='WTA')&&<span className="market-feed-meta-secondary"><ShippingCouriers couriers={listing.shippingCouriers??[]} language={locale}/></span>}
                      </small>
                    </div>
                    <div className="market-feed-trade">
                      <div className="market-feed-status">
                        <b>{listing.type==='WTA'?<Gavel size={12} aria-hidden="true"/>:fullySold||fullyReserved||listing.type==='WTS'?<Store size={12} aria-hidden="true"/>:<Search size={12} aria-hidden="true"/>}{listing.type==='WTA'?(listing.auctions&&listing.auctions.length>1?(locale==='ID'?`${listing.auctions.length} lelang`:`${listing.auctions.length} auctions`):totalCards>1?(locale==='ID'?'Lot lelang':'Auction lot'):(locale==='ID'?'Lelang':'Auction')):fullySold?(locale==='ID'?'Baru terjual':'Just sold'):fullyReserved?(locale==='ID'?'Dipesan':'Reserved'):listing.type==='WTB'?(locale==='ID'?'Dicari':'Buying'):(locale==='ID'?'Dijual':'Selling')}</b>
                        {listing.type==='WTA'&&listing.auction&&(()=>{
                          const slots=listing.auctions?.length?listing.auctions:[listing.auction];
                          const totalBids=slots.reduce((sum,s)=>sum+(s.bidCount||0),0);
                          const activeSlots=slots.filter(s=>s.status==='ACTIVE'&&Date.parse(s.endsAt)>Date.now());
                          const nearestSlot=(activeSlots.length?activeSlots:slots).reduce((best,cur)=>Date.parse(cur.endsAt)<Date.parse(best.endsAt)?cur:best,slots[0]);
                          const a=nearestSlot;
                          const startsAtMs=a.startsAt?Date.parse(a.startsAt):NaN;
                          const isScheduled=a.status==='ACTIVE'&&Number.isFinite(startsAtMs)&&startsAtMs>Date.now();
                          const targetMs=isScheduled?startsAtMs:Date.parse(a.endsAt);
                          const remainingMs=targetMs-Date.now();
                          const totalMin=Math.max(0,Math.floor(remainingMs/60000));
                          const days=Math.floor(totalMin/1440);
                          const hours=Math.floor((totalMin%1440)/60);
                          const mins=totalMin%60;
                          const durationText=days>0?(locale==='ID'?`${days}h ${hours}j`:`${days}d ${hours}h`)
                            :hours>0?(locale==='ID'?`${hours}j ${mins}m`:`${hours}h ${mins}m`)
                            :`${Math.max(1,mins)}m`;
                          const timeLabel=isScheduled
                            ?(locale==='ID'?`Mulai ${durationText} lagi`:`Starts in ${durationText}`)
                            :remainingMs<=0||a.status!=='ACTIVE'
                              ?(locale==='ID'?'Berakhir':'Ended')
                              :(locale==='ID'?`${durationText} lagi`:`${durationText} left`);
                          const livePrice=a.bidCount>0?a.currentBid:(a.startingBid||listing.amount);
                          const isEndingSoon=!isScheduled&&a.status==='ACTIVE'&&remainingMs>0&&remainingMs<=2*60*60*1000;
                          const isNearBin=!isScheduled&&a.status==='ACTIVE'&&Boolean(a.buyNowPrice)&&a.bidCount>0&&livePrice>=(a.buyNowPrice??0)*0.85;
                          const isHot=!isScheduled&&a.status==='ACTIVE'&&totalBids>=5;
                          return <>
                            <span className="market-feed-auction-timer">{timeLabel}</span>
                            {!isScheduled&&<span className="market-feed-held-count">{totalBids>0?(locale==='ID'?`${totalBids} bid`:`${totalBids} ${totalBids===1?'bid':'bids'}`):(locale==='ID'?'Belum ada bid':'No bids yet')}</span>}
                            {isScheduled?<span className="market-feed-auction-tag is-scheduled">{locale==='ID'?'Akan datang':'Upcoming'}</span>:isEndingSoon?<span className="market-feed-auction-tag is-ending">{locale==='ID'?'Segera berakhir':'Ending soon'}</span>:isNearBin?<span className="market-feed-auction-tag is-close-bin">{locale==='ID'?'Dekat Buy Out':'Near Buy Out'}</span>:isHot?<span className="market-feed-auction-tag is-hot">{locale==='ID'?'Ramai':'Hot'}</span>:null}
                          </>;
                        })()}
                        {heldCards>0&&!fullyReserved&&listing.type==='WTS'&&<span className="market-feed-held-count">{locale==='ID'?`${heldCards} ${isGeneralListing?'barang':'kartu'} dipesan`:`${heldCards} ${isGeneralListing?(heldCards===1?'item':'items'):(heldCards===1?'card':'cards')} reserved`}</span>}
                      </div>
                      <div className="market-feed-price">
                        {(()=>{
                          const baseCurr:MarketCurrency=listing.currency==='USD'?'USD':'IDR';
                          const altCurr:MarketCurrency=baseCurr==='USD'?'IDR':'USD';
                          const showAlt=listing.tradeScope==='BOTH';
                          if(listing.type==='WTA'&&listing.auction){
                            if(listing.auctions&&listing.auctions.length>1){
                              const liveBids=listing.auctions.map(s=>s.bidCount>0?s.currentBid:s.startingBid);
                              const minBid=Math.min(...liveBids);
                              const binPrices=listing.auctions.map(s=>s.buyNowPrice??0).filter(v=>v>0);
                              const minBin=binPrices.length?Math.min(...binPrices):0;
                              return <>
                                <strong>
                                  {locale==='ID'?'Mulai ':'From '}
                                  {formatMoney(minBid,baseCurr)}
                                  {minBin>0&&<span className="market-feed-bin-inline">BIN {formatMoney(minBin,baseCurr)}</span>}
                                </strong>
                                {showAlt&&minBid>0&&<span>≈ {formatMoney(convertMoney(minBid,baseCurr,altCurr),altCurr)}</span>}
                              </>;
                            }
                            const liveBid=listing.auction.bidCount>0?listing.auction.currentBid:(listing.auction.startingBid||listing.amount);
                            const bin=listing.auction.buyNowPrice&&listing.auction.buyNowPrice>0?listing.auction.buyNowPrice:0;
                            return <>
                              <strong>
                                {formatMoney(liveBid,baseCurr)}
                                {bin>0&&<span className="market-feed-bin-inline">BIN {formatMoney(bin,baseCurr)}</span>}
                              </strong>
                              {showAlt&&liveBid>0&&<span>≈ {formatMoney(convertMoney(liveBid,baseCurr,altCurr),altCurr)}</span>}
                            </>;
                          }
                          return <>
                            <strong>{listing.amount>0?formatMoney(listing.amount,baseCurr):(locale==='ID'?'Harga belum diatur':'Price not set')}</strong>
                            {showAlt&&listing.amount>0&&<span>≈ {formatMoney(convertMoney(listing.amount,baseCurr,altCurr),altCurr)}</span>}
                          </>;
                        })()}
                      </div>
                    </div>
                  </>
                );
                const rowClass=`market-feed-row ${listing.type==='WTB'?'is-wtb':listing.type==='WTA'?'is-wta':'is-wts'}${listing.isOwner?'':' has-row-action'}${!listing.isOwner&&listing.type==='WTS'&&items.length===1?' has-cart-action':''}`;
                return <article key={listing.id} data-listing-id={listing.id} className={`${rowClass} market-feed-entry`}>
                  <div className="market-feed-row-content">{content}</div>
                  <Link href={listingHref(listing,gameSlug==='all'?(listingGame??'all'):gameSlug)} className="market-feed-row-link" aria-label={locale==='ID'?`Buka ${listing.title}`:`Open ${listing.title}`}/>
                  {!listing.isOwner&&<div className="market-feed-row-actions">
                    {listing.type==='WTB'&&<Link href={listingHref(listing,gameSlug==='all'?(listingGame??'all'):gameSlug)} className="button secondary is-icon-only market-icon-action market-feed-offer-cards" title={isGeneralListing?(locale==='ID'?'Tawarkan barang':'Offer item'):(locale==='ID'?'Tawarkan kartu':'Offer cards')} aria-label={isGeneralListing?(locale==='ID'?'Tawarkan barang':'Offer item'):(locale==='ID'?'Tawarkan kartu':'Offer cards')}>{isGeneralListing?<Store size={17}/>:<Cards size={17}/>}</Link>}
                    {listing.type==='WTS'&&!fullyReserved&&items.length===1&&items[0].quantity>0&&(items[0].availableQuantity??items[0].quantity)>0&&<MarketFeedCartButton listing={listing} printingId={items[0].printingId} locale={locale}/>}
                    <SaveListingButton listingId={listing.id} language={locale} iconOnly/>
                  </div>}
                </article>;
              })}
            </section>
            {listingsLoading&&<div className={`market-feed-skeleton is-${listingView}`} role="status" aria-label={locale==='ID'?'Memuat listing Market':'Loading Market listings'}>{Array.from({length:listingView==='grid'?6:5},(_,index)=><div className={`market-feed-skeleton-row is-${(['card','sealed','item','bundle'] as const)[index%4]}`} key={index}><i/><span><b/><b/><small/></span><strong/></div>)}</div>}
            {!listingsLoading&&error&&(
              <div className="market-feed-empty" role="alert"><Store size={26}/><h2>{locale==='ID'?'Listing tidak dapat dimuat':'Listings could not load'}</h2><p>{locale==='ID'?'Coba lagi sebentar lagi.':'Try again in a moment.'}</p><button type="button" className="button secondary" onClick={()=>void refresh()}>{locale==='ID'?'Coba lagi':'Retry'}</button></div>
            )}
            {!listingsLoading&&!error&&!displayListings.length && (
              <div className="market-feed-empty">
                <Store size={26}/>
                <h2>{locale==='ID'?'Tidak ada listing yang cocok':'No matching listings'}</h2>
                <p>
                  {query.trim().length>0
                    ? (locale==='ID'?`Belum ada listing aktif untuk "${query}".`:`No active listings matched "${query}".`)
                    : (locale==='ID'?'Saat ini belum ada listing yang cocok dengan filter yang dipilih.':'There are currently no listings matching the selected filter.')}
                </p>
                {query.trim().length>0 && (
                  <button
                    type="button"
                    className="market-scope-switch-btn"
                    onClick={() => setFeedScope('cards')}
                  >
                    <Search size={14} />
                    {locale==='ID'?`Cari "${query}" di Katalog Kartu`:`Search "${query}" in Card Catalog`} &rarr;
                  </button>
                )}
              </div>
            )}
            <aside className="market-partner-banner" aria-label={locale==='ID'?'Kemitraan dan konsinyasi':'Partnerships and consignment'}>
              <div>
                <strong>{locale==='ID'?'Punya toko hobi atau akun konsinyasi?':'Run a hobby shop or consignment page?'}</strong>
                <span>{locale==='ID'?'Bergabunglah sebagai Partner Unggulan VivrePlay dengan checkout rekber resmi dan eksposur katalog.':'Join VivrePlay as a Featured Partner with official escrow checkout and catalog visibility.'}</span>
              </div>
              <button type="button" className="button secondary" onClick={()=>setPartnerOpen(true)}>
                <Handshake size={16}/>
                <span>{locale==='ID'?'Partner & Konsinyasi':'Partner & Consign'}</span>
              </button>
            </aside>
          </>
        )}
      </div>
      {/* Create Listing Modal Dialog */}
      <Dialog open={open} modal={!marketVaultOpen} onOpenChange={next=>{if(!next&&(marketVaultOpen||bulkListingOpen))return;if(!next)configLoadVersion.current++;setOpen(next)}}>
        <DialogContent className={`listing-dialog market-sell-dialog ${listingType==='WTB'?'is-buying-request':'is-selling-listing'}`}>
          <div className="market-sell-heading">
            <div className="market-sell-heading-actions"><span>{listingType==='WTB'?(locale==='ID'?'CARI UNTUK DIBELI':'LOOKING TO BUY'):listingType==='WTA'?(locale==='ID'?'BUAT LELANG':'CREATE AUCTION'):(locale==='ID'?'BUAT LISTING':'CREATE LISTING')}</span><button type="button" className="market-sell-manage-listings" onClick={()=>{setOpen(false);setQuickPanel(null);setAccountPanel('listings')}}><ClipboardText size={15}/>{locale==='ID'?'Listing saya':'My listings'}</button></div>
            <DialogTitle>
              {sealedMode?(listingType==='WTS'?(locale==='ID'?'Jual produk':'Sell a product'):(locale==='ID'?'Cari produk':'Find a product')):configuringCard
                ? activeCardObj?.gameSlug==='pokemon'
                  ? (listingType==='WTB'?(locale==='ID'?'Atur kartu Pokémon yang ingin dibeli':'Set up a Pokémon card you want to buy'):listingType==='WTA'?(locale==='ID'?'Atur kartu Pokémon untuk lelang':'Set up your Pokémon card for auction'):(locale==='ID'?'Atur kartu Pokémon untuk dijual':'Set up your Pokémon card for sale'))
                  : (listingType==='WTB'?(locale==='ID'?'Atur kartu yang ingin dibeli':'Set up a card you want to buy'):listingType==='WTA'?(locale==='ID'?'Atur kartu untuk lelang':'Set up your card for auction'):(locale==='ID'?'Atur kartu untuk dijual':'Set up your card for sale'))
                : hasBundleItems
                  ? (listingType==='WTB'?(locale==='ID'?'Tinjau kartu yang ingin dibeli':'Review cards to buy'):listingType==='WTA'?(locale==='ID'?'Tinjau lelang':'Review your auction'):(locale==='ID'?'Tinjau listing':'Review your listing'))
                  : listingType==='WTB'?(locale==='ID'?'Pilih kartu untuk dibeli':'Choose cards to buy'):listingType==='WTA'?(locale==='ID'?'Pilih kartu untuk dilelang':'Select cards to auction'):(locale==='ID'?'Pilih kartu untuk dijual':'Select cards to sell')
              }
            </DialogTitle>
            <DialogDescription>
              {sealedMode?(listingType==='WTS'?(locale==='ID'?'Pilih produk dan tetapkan harga':'Choose a product and set your price'):(locale==='ID'?'Pilih produk dan tetapkan tawaran':'Choose a product and set your offer')):configuringCard
                  ? activeCardObj?.gameSlug==='pokemon'
                  ? (listingType==='WTB'?(locale==='ID'?'Pilih cetakan, kondisi, jumlah, dan tawaran':'Choose a printing, condition, quantity, and offer'):listingType==='WTA'?(locale==='ID'?'Pilih cetakan, kondisi, jumlah, dan nilai awal':'Choose a printing, condition, quantity, and starting value'):(locale==='ID'?'Pilih cetakan, kondisi, jumlah, dan harga':'Choose a printing, condition, quantity, and price'))
                  : (listingType==='WTB'?(locale==='ID'?'Pilih cetakan, jenis kartu, jumlah, dan tawaran':'Choose a printing, card type, quantity, and offer'):listingType==='WTA'?(locale==='ID'?'Pilih cetakan, kondisi, jumlah, dan nilai awal':'Choose a printing, condition, quantity, and starting value'):(locale==='ID'?'Pilih cetakan, kondisi, jumlah, dan harga':'Choose a printing, condition, quantity, and price'))
                : hasBundleItems
                  ? (listingType==='WTB'?(locale==='ID'?'Periksa kartu dan total anggaran':'Review the cards and total budget'):listingType==='WTA'?(locale==='ID'?'Periksa kartu dan aturan lelang':'Review the cards and auction rules'):(locale==='ID'?'Periksa kartu dan total harga':'Review the cards and total price'))
                  : listingType==='WTB'?(locale==='ID'?'Cari di katalog atau pilih kartu dari Wishlist':'Search the catalog or choose cards from your Wishlist'):(locale==='ID'?'Cari di katalog atau pilih kartu dari Vault':'Search the catalog or choose cards from your Vault')
              }
            </DialogDescription>
          </div>
          <div className="market-sell-body">
            {!configuringCard&&!hasBundleItems&&!sealedMode&&(
              <div className="market-sealed-switch-row">
                <div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Jenis barang':'Item type'}><button type="button" className="is-active" aria-pressed="true" onClick={()=>setSealedMode(false)}>{locale==='ID'?'Kartu':'Cards'}</button><button type="button" aria-pressed="false" onClick={()=>{if(listingType==='WTA')setListingType('WTS');setSealedMode(true);}}>{locale==='ID'?'Produk':'Products'}</button></div>
                <div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Mode listing':'Listing mode'}>
                  <button type="button" className={listingType==='WTS'?'is-active':''} aria-pressed={listingType==='WTS'} onClick={()=>setListingType('WTS')}>{locale==='ID'?'Jual':'Sell'}</button>
                  <button type="button" className={listingType==='WTA'?'is-active':''} aria-pressed={listingType==='WTA'} onClick={()=>setListingType('WTA')}>{locale==='ID'?'Lelang (WTA)':'Auction (WTA)'}</button>
                  <button type="button" className={listingType==='WTB'?'is-active':''} aria-pressed={listingType==='WTB'} onClick={()=>setListingType('WTB')}>{locale==='ID'?'Beli':'Buy'}</button>
                </div>
              </div>
            )}
            {sealedMode?<MarketSealedComposer type={listingType==='WTA'?'WTS':listingType} initialProduct={composerProduct} modeControl={<div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Jenis barang':'Item type'}><button type="button" aria-pressed="false" onClick={()=>setSealedMode(false)}>{locale==='ID'?'Kartu':'Cards'}</button><button type="button" className="is-active" aria-pressed="true" onClick={()=>setSealedMode(true)}>{locale==='ID'?'Produk':'Products'}</button></div>} onPublished={()=>{setOpen(false);setSealedMode(false);setComposerProduct(undefined);void refresh();void refreshAccount();}} onAddToBundle={listingType==='WTS'?item=>{const max=listingLimits.maxProductStock??10;const used=bundleProducts.reduce((sum,current)=>sum+current.quantity,0);if(used+item.quantity>max){toast.error(locale==='ID'?`Maksimal ${max} unit produk dalam satu listing.`:`A listing can include up to ${max} product units.`);return;}const next=[...bundleProducts,{...item,id:crypto.randomUUID()}];setBundleProducts(next);if(!hasBundleItems)setListingTitle(item.title);else if(bundleCards.length===1&&bundleProducts.length===0)setListingTitle(`${bundleCards[0].card.name} bundle`);setListingPrice(String(bundleCards.reduce((sum,card)=>sum+card.quantity*card.unitAmount,0)+next.reduce((sum,product)=>sum+product.unitAmount*product.quantity,0)));setSealedMode(false);setIsAddingAnother(false);}:undefined}/>:directSellLoading?<div className="market-direct-sell-loading" role="status" aria-label={locale==='ID'?'Memuat pilihan jual':'Loading sell options'}><span/><span/><span/></div>:<>
            {/* VIEW 1: Card Configuration Step */}
            {configuringCard&&activeCardObj?(
              <div className="listing-selection">
                <div className="listing-selection-left">
                  <div className="listing-selection-card-preview">
                  <CardArt card={activeCardObj} missingImageAction={activeCardObj.gameSlug==='pokemon'&&<FeedbackLaunchButton className="pokemon-missing-image-report" request={{initialCategory:'missing-printing',cardCode:activeCardObj.code,printingId:activeCardObj.id}} title="Report this missing card image">Report missing image</FeedbackLaunchButton>}/>
                  </div>
                  <button
                    type="button"
                    className="listing-change-card-btn"
                    aria-label={hasBundleItems?(locale==='ID'?'Kembali ke paket':'Back to bundle'):(locale==='ID'?'Ganti kartu':'Change card')}
                    onClick={()=>{
                      configLoadVersion.current++;
                      setConfiguringCard(null);
                      if(!hasBundleItems){
                        setCardSearch('');
                        setCardPrintings([]);
                      }
                    }}
                  >
                    <ArrowLeft size={13}/>
                    <span>{hasBundleItems?(locale==='ID'?'Kembali':'Back'):(locale==='ID'?'Ganti':'Change')}</span>
                  </button>
                </div>
                <div className="listing-selection-right">
                  <div className="listing-selection-header">
                    <p className="eyebrow">{listingType==='WTB'?(locale==='ID'?'KARTU UNTUK DIBELI':'CARD TO BUY'):listingType==='WTA'?(locale==='ID'?'KARTU UNTUK DILELANG':'CARD FOR AUCTION'):(locale==='ID'?'KARTU UNTUK DIJUAL':'CARD FOR SALE')}</p>
                    <h3>{activeCardObj.name}</h3>
                    <p className={`listing-card-sub${activeCardObj.gameSlug==='pokemon'?' is-pokemon':''}`}>
                      <span className="market-sell-code">{activeCardObj.gameSlug==='pokemon'?pokemonPublicReference({code:activeCardObj.code,setCode:activeCardObj.setCode,printingCode:activeCardObj.printingCode,localCardNumber:activeCardObj.localCardNumber}):activeCardObj.code}</span>
                      {activeCardObj.gameSlug==='pokemon'?<PokemonMarketType card={activeCardObj}/>:<span>{activeCardObj.type}</span>}
                      {activeCardObj.gameSlug==='pokemon'&&activeCardObj.language&&<span>{activeCardObj.language}</span>}
                      {marketRarity(activeCardObj)&&<span className="market-sell-rarity">{marketRarity(activeCardObj)}</span>}
                      {activeCardObj.gameSlug!=='pokemon'&&activeCardObj.variant&&printingLabel(activeCardObj.variant,activeCardObj.setCode,activeCardObj.printingCode)!=='Standard'&&<span className="listing-variant-tag">{locale==='ID'&&/^Alt(?:ernate)? art$/i.test(printingLabel(activeCardObj.variant,activeCardObj.setCode,activeCardObj.printingCode))?'Ilustrasi alternatif':printingLabel(activeCardObj.variant,activeCardObj.setCode,activeCardObj.printingCode)}</span>}
                    </p>
                  </div>
                  {/* Printing Selector Strip */}
                  {cardPrintings.length>1&&(
                    <div className="listing-printings-section">
                      <div className="listing-printings-header">
                        <span>{locale==='ID'?'PILIH VERSI CETAK':'CHOOSE PRINTING'}</span>
                        {printingLanguages.length>1&&(
                          <div className="listing-printings-langs">
                            {printingLanguages.map(l=>(
                              <button
                                key={l}
                                type="button"
                                className={printingLang===l?'active':''}
                                onClick={()=>{
                                  const firstForLang=cardPrintings.find(p=>p.language===l);
                                  if(firstForLang){
                                    handleSelectPrinting(firstForLang.id);
                                  }
                                }}
                              >
                                {l}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className={`listing-printings-strip-wrap${printingStripScroll.left?' can-scroll-left':''}${printingStripScroll.right?' can-scroll-right':''}`}>
                      <div key={printingLang} ref={printingStripRef} onScroll={updatePrintingStripScroll} className="listing-printings-strip" role="radiogroup" aria-label={locale==='ID'?'Versi cetak kartu':'Card printings'}>
                        {cardPrintings.filter(p=>p.language===printingLang).map(p=>{
                          const isSelected=p.id===selectedPrintingId;
                          const label=printingLabel(p.variant,p.set_code,p.printing_code);
                          const displayLabel=label==='Standard'?(locale==='ID'?'Reguler':'Regular'):label;
                          const pillCard=printingToCard(configuringCard,p);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              className={`listing-printing-pill ${isSelected?'is-selected':''}`}
                              onClick={()=>handleSelectPrinting(p.id)}
                              aria-checked={isSelected}
                              role="radio"
                            >
                              <div className="listing-printing-thumb">
                                <CardArt card={pillCard}/>
                              </div>
                              <div className="listing-printing-info">
                                <strong>{displayLabel}</strong>
                                <small>{p.set_code??configuringCard.setCode??''} {marketRarity(configuringCard,p.language)&&<span>{marketRarity(configuringCard,p.language)}</span>}</small>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      </div>
                    </div>
                  )}
                  {/* Yuyutei Benchmark & Auto IDR Conversion Box */}
                  {(activeCardObj.language==='JP'||benchmark)&&(
                    <div className="listing-benchmark-box">
                      <div className="listing-benchmark-info">
                        <div className="listing-benchmark-header">
                          <span className="listing-benchmark-badge">{locale==='ID'?'Harga Yuyutei':'Yuyutei price'}</span>
                          {benchmarkLoading&&<small>{locale==='ID'?'Memuat harga Yuyutei...':'Loading Yuyutei price...'}</small>}
                        </div>
                        {benchmark?(
                          <div className="listing-benchmark-price">
                            <span className="listing-benchmark-jpy">¥{benchmark.amount.toLocaleString()}</span>
                            <span className="listing-benchmark-approx">≈</span>
                            <strong className="listing-benchmark-idr">
                              Rp {Math.round((benchmark.normalizedAmount||(benchmark.amount*110))*benchmarkMultiplier/100).toLocaleString('id-ID')}
                            </strong>
                          </div>
                        ):(
                            <small>{locale==='ID'?'Harga Yuyutei tidak tersedia untuk cetakan JP ini.':'No Yuyutei price is available for this JP printing.'}</small>
                        )}
                      </div>
                      {benchmark?.amount&&(
                        <div className="listing-benchmark-actions">
                          <div className="listing-benchmark-rate">
                            <span>{locale==='ID'?'Harga dibanding Yuyutei':'Price vs Yuyutei'}</span>
                            <output aria-live="polite">{benchmarkMultiplierLabel}</output>
                            <div className="market-slider-wrap">
                              <Slider
                                className="listing-benchmark-slider"
                                min={benchmarkSliderMin}
                                max={benchmarkSliderMax}
                                step={benchmarkSliderStep}
                                value={[benchmarkMultiplier]}
                                onValueChange={([value])=>value!==undefined&&setBenchmarkMultiplier(value)}
                                aria-label={locale==='ID'?'Persentase harga dibanding Yuyutei':'Price percentage against Yuyutei'}
                              />
                              <div className="market-slider-checkpoints" aria-hidden="true">{Array.from({length:Math.floor((benchmarkSliderMax-benchmarkSliderMin)/5)+1},(_,index)=><i key={index} style={{left:`${((benchmarkSliderMin+index*5-benchmarkSliderMin)/(benchmarkSliderMax-benchmarkSliderMin))*100}%`}}/>)}</div>
                            </div>
                            <div className="listing-benchmark-range" aria-hidden="true"><span>{benchmarkSliderMin}%</span><span>{benchmarkSliderMax}%</span></div>
                          </div>
                          <button
                            type="button"
                            className="listing-benchmark-apply-btn"
                            onClick={()=>{
                              const yytIdr=benchmark.normalizedAmount||Math.round(benchmark.amount*110);
                              const suggested=Math.round(yytIdr*benchmarkMultiplier/100);
    setItemPrice(String(suggested));
    setCardOpenBid(String(suggested>1000?Math.max(1000,Math.round((suggested*0.6)/1000)*1000):suggested));
    if(listingType==='WTA')setAuctionBuyNowPrice(String(suggested));
                            }}
                          >
                            {locale==='ID'?'Gunakan harga ini':'Use this price'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {activeCardObj.gameSlug==='pokemon'&&selectedPrintingId&&<details className="market-pokemon-listing-activity"><summary>{locale==='ID'?'Aktivitas pasar':'Market activity'}</summary><CardMarketPanel game="pokemon" printingId={selectedPrintingId} printing={{language:activeCardObj.language,setCode:activeCardObj.setCode,printingCode:activeCardObj.printingCode,localCardNumber:activeCardObj.localCardNumber,variant:activeCardObj.variant}} disableExternalPrice/></details>}
                  {/* Pick an owned copy for sale, or the kind of copy wanted. */}
                  {listingType==='WTS'&&ownedCopiesForConfig.length>0&&(
                    <fieldset className="market-owned-copy-picker">
                      <legend>{locale==='ID'?'Pilih salinan dari koleksi':'Choose a copy from your Vault'}</legend>
                      <div role="radiogroup" aria-label={locale==='ID'?'Salinan koleksi':'Vault copies'}>
                        {ownedCopiesForConfig.map(item=><button key={item.id} type="button" role="radio" aria-checked={itemInstance===item.id} className={itemInstance===item.id?'is-selected':''} onClick={()=>{setItemInstance(item.id);setItemCondition(item.condition||'NM');setItemProductType(item.type)}}><span className="market-copy-condition">{item.type==='GRADED'?`${item.provider||'Graded'} ${item.grade||''}`.trim():item.condition||'NM'}</span><span>{item.quantity} {locale==='ID'?'salinan':'copies'}</span><small>{locale==='ID'?'Di koleksi':'In Vault'}</small></button>)}
                      </div>
                    </fieldset>
                  )}
                  {listingType==='WTB'&&<fieldset className="market-condition-field market-product-type-field"><legend>{locale==='ID'?'Jenis kartu':'Card type'}</legend><div className="market-product-type-options" role="radiogroup" aria-label={locale==='ID'?'Jenis kartu':'Card type'}><button type="button" role="radio" aria-checked={itemProductType==='RAW'} className={itemProductType==='RAW'?'selected':''} onClick={()=>{setItemProductType('RAW');setItemQuantity(1)}}>{locale==='ID'?'Kartu mentah':'Raw card'}</button><button type="button" role="radio" aria-checked={itemProductType==='GRADED'} className={itemProductType==='GRADED'?'selected':''} onClick={()=>{setItemProductType('GRADED');setItemQuantity(1)}}>{locale==='ID'?'Slab':'Graded slab'}</button></div></fieldset>}
                  {configuredProductType==='GRADED'?(listingType==='WTB'?<div className="market-slab-wanted-fields"><div className="market-partner-field"><span>{locale==='ID'?'Perusahaan grading':'Grading company'}</span><Select value={wantedGradingCompany} onValueChange={setWantedGradingCompany}><SelectTrigger className="market-product-select-trigger"><SelectValue/></SelectTrigger><SelectContent>{GRADING_PROVIDERS.map(provider=><SelectItem key={provider.id} value={provider.shortName}>{provider.shortName}</SelectItem>)}</SelectContent></Select></div><label>{locale==='ID'?'Nilai':'Grade'}<input value={wantedGrade} onChange={event=>setWantedGrade(event.target.value)} maxLength={20} placeholder="10"/></label></div>:<p className="market-slab-selected-note">{selectedVaultCopy?.provider} {selectedVaultCopy?.grade}{selectedVaultCopy?.certification&&<> <span>Certificate #{selectedVaultCopy.certification}</span></>}</p>):(
                    <div className="form-row">
                      <fieldset className="market-condition-field">
                        <legend>{listingType==='WTB'?(locale==='ID'?'Kondisi yang dicari':'Condition wanted'):(locale==='ID'?'Kondisi kartu':'Card condition')}</legend>
                        <div className="market-condition-options" role="radiogroup" aria-label={listingType==='WTB'?(locale==='ID'?'Kondisi yang dicari':'Condition wanted'):(locale==='ID'?'Kondisi kartu':'Card condition')}>
                          {[
                            {code:'NM',name:locale==='ID'?'Hampir baru':'Near Mint',hint:locale==='ID'?'Seperti baru':'Like new'},
                            {code:'LP',name:locale==='ID'?'Sedikit dimainkan':'Lightly Played',hint:locale==='ID'?'Sedikit bekas':'Minor wear'},
                            {code:'MP',name:locale==='ID'?'Cukup dimainkan':'Moderately Played',hint:locale==='ID'?'Terlihat bekas':'Visible wear'},
                            {code:'HP',name:locale==='ID'?'Sering dimainkan':'Heavily Played',hint:locale==='ID'?'Banyak bekas':'Heavy wear'},
                            {code:'DMG',name:locale==='ID'?'Rusak':'Damaged',hint:locale==='ID'?'Lipat atau rusak':'Creases or damage'},
                          ].map(option=><button key={option.code} type="button" role="radio" aria-checked={itemCondition===option.code} className={`market-condition-option ${itemCondition===option.code?'selected':''}`} onClick={()=>setItemCondition(option.code)}>
                            <b>{option.code}</b><span>{option.name}</span><small>{option.hint}</small>
                          </button>)}
                        </div>
                      </fieldset>
                    </div>
                  )}
                  {/* Quantity and Price Row */}
                  <div className="form-row">
                    <label>
                      {listingType==='WTB'?(locale==='ID'?'Jumlah yang dicari':'Copies wanted'):(locale==='ID'?'Jumlah':'Quantity')}
                      <div className="market-sell-stepper-wrap">
                        <div className="market-sell-bundle-stepper">
                          <button
                            type="button"
                            onClick={()=>setItemQuantity(q=>Math.max(1,q-1))}
                            disabled={itemQuantity<=1}
                            aria-label={locale==='ID'?'Kurangi jumlah':'Decrease quantity'}
                          >
                            <Minus size={13}/>
                          </button>
                          <span>{itemQuantity}</span>
                          <button
                            type="button"
                            onClick={()=>{
                              const used=bundleCards.filter(card=>marketCardIdentity(card.card)===marketCardIdentity(activeCardObj)).reduce((sum,card)=>sum+card.quantity,0);
                              const max=configuredProductType==='GRADED'?1:Math.min(listingLimits.maxCopiesPerCard-used,listingLimits.maxListingCopies-bundleCards.reduce((sum,card)=>sum+card.quantity,0),listingType==='WTS'&&ownedCopiesForConfig.length>0?(ownedCopiesForConfig.find(c=>c.id===itemInstance)?.quantity||1):listingLimits.maxCopiesPerCard);
                              setItemQuantity(q=>Math.min(max,q+1));
                            }}
                            disabled={itemQuantity>=(configuredProductType==='GRADED'?1:Math.min(listingLimits.maxCopiesPerCard-bundleCards.filter(card=>marketCardIdentity(card.card)===marketCardIdentity(activeCardObj)).reduce((sum,card)=>sum+card.quantity,0),listingLimits.maxListingCopies-bundleCards.reduce((sum,card)=>sum+card.quantity,0),listingType==='WTS'&&ownedCopiesForConfig.length>0?(ownedCopiesForConfig.find(c=>c.id===itemInstance)?.quantity||1):listingLimits.maxCopiesPerCard))}
                            aria-label={locale==='ID'?'Tambah jumlah':'Increase quantity'}
                          >
                            <Plus size={13}/>
                          </button>
                        </div>
                      </div>
                    </label>
                    {listingType!=='WTA'?(
                    <label>
                      {listingType==='WTB'?(locale==='ID'?'Tawaran per kartu (IDR)':'Your offer per card (IDR)'):(locale==='ID'?'Harga per kartu (IDR)':'Price per card (IDR)')}
                      <IdrInput
                        aria-describedby="market-unit-price-help"
                        value={itemPrice}
                        onValueChange={nextPrice=>{
                          itemPriceEdited.current=true;
                          setItemPrice(nextPrice);
                          const yytIdr=benchmark&&(benchmark.normalizedAmount||Math.round(benchmark.amount*110));
                          if(yytIdr&&Number(nextPrice)>0)setBenchmarkMultiplier(Math.round(Number(nextPrice)/yytIdr*1000)/10);
                        }}
                        placeholder={locale==='ID'?'Contoh: 75,000':'e.g. 75,000'}
                        required
                      />
                      <small id="market-unit-price-help">{locale==='ID'?'Harga saran bisa diubah langsung sebelum ditambahkan.':'You can edit the suggested price before adding this card.'}</small>
                    </label>
                    ):(
                    <label>
                      {locale==='ID'?'Open Bid / Bid Awal (IDR)':'Open Bid / Starting Bid (IDR)'}
                      <IdrInput
                        value={cardOpenBid}
                        onValueChange={val=>{itemPriceEdited.current=true;setCardOpenBid(val);}}
                        placeholder={locale==='ID'?'Contoh: 50,000':'e.g. 50,000'}
                        required
                      />
                      <small>{locale==='ID'?'Harga pembuka untuk kartu ini.':'Opening bid for this card.'}</small>
                    </label>
                    )}
                  </div>
                  {listingType==='WTA'&&(
                    <div className="market-auction-config">
                      <div className="form-row">
                        <label>
                          <span>{locale==='ID'?'Harga Buy Out / BIN (opsional, IDR)':'Buy Out / BIN price (optional, IDR)'}</span>
                          <IdrInput
                            value={auctionBuyNowPrice}
                            onValueChange={setAuctionBuyNowPrice}
                            placeholder={locale==='ID'?'Kosongkan jika tanpa Buy Out':'Leave blank for auction-only'}
                          />
                        </label>
                        <label>
                          <span>{locale==='ID'?'Kelipatan bid minimal (IDR)':'Minimum bid increment (IDR)'}</span>
                          <IdrInput
                            value={auctionIncrement}
                            onValueChange={setAuctionIncrement}
                            required
                          />
                        </label>
                      </div>
                      <div className="form-row">
                        <div className="market-partner-field">
                          <span>{locale==='ID'?'Aturan berakhir lelang':'Auction end rule'}</span>
                          <Select value={auctionDurationMode} onValueChange={v=>setAuctionDurationMode(v as 'ROLLING_24H'|'ROLLING_48H'|'FIXED')}>
                            <SelectTrigger className="market-product-select-trigger"><SelectValue/></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ROLLING_24H">{locale==='ID'?'24 jam setelah bid terakhir':'24h after last bid'}</SelectItem>
                              <SelectItem value="ROLLING_48H">{locale==='ID'?'48 jam setelah bid terakhir':'48h after last bid'}</SelectItem>
                              <SelectItem value="FIXED">{locale==='ID'?'Waktu akhir tetap':'Fixed end time'}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      {auctionDurationMode==='FIXED'&&(
                        <div className="market-auction-fixed-box">
                          <div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Jenis waktu akhir':'End time mode'}>
                            <button type="button" className={auctionFixedMode==='preset'?'is-active':''} aria-pressed={auctionFixedMode==='preset'} onClick={()=>setAuctionFixedMode('preset')}>{locale==='ID'?'Durasi cepat':'Quick duration'}</button>
                            <button type="button" className={auctionFixedMode==='custom'?'is-active':''} aria-pressed={auctionFixedMode==='custom'} onClick={()=>setAuctionFixedMode('custom')}>{locale==='ID'?'Tanggal & jam':'Date & time'}</button>
                          </div>
                          {auctionFixedMode==='preset'?(
                            <div className="market-partner-field">
                              <span>{locale==='ID'?'Durasi lelang (jam)':'Auction duration (hours)'}</span>
                              <Select value={auctionFixedHours} onValueChange={setAuctionFixedHours}>
                                <SelectTrigger className="market-product-select-trigger"><SelectValue/></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="24">{locale==='ID'?'24 jam':'24 hours'}</SelectItem>
                                  <SelectItem value="48">{locale==='ID'?'48 jam (2 hari)':'48 hours (2 days)'}</SelectItem>
                                  <SelectItem value="72">{locale==='ID'?'72 jam (3 hari)':'72 hours (3 days)'}</SelectItem>
                                  <SelectItem value="168">{locale==='ID'?'168 jam (7 hari)':'168 hours (7 days)'}</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          ):(
                            <label>
                              <span>{locale==='ID'?'Tanggal & jam berakhir':'End date & time'}</span>
                              <input
                                type="datetime-local"
                                step="1"
                                value={auctionFixedEndsAt}
                                onChange={event=>setAuctionFixedEndsAt(event.target.value)}
                                required
                              />
                              <small>{locale==='ID'?'Minimal 1 jam dan maksimal 30 hari dari sekarang.':'Minimum 1 hour and up to 30 days from now.'}</small>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {(listingType==='WTS'||listingType==='WTA')&&(
                    <div className="market-card-photo-upload-box">
                      <div className="market-product-photo-header">
                        <strong>{locale==='ID'?'Foto asli kartu (opsional)':'Real card photos (optional)'}</strong>
                        <span>{itemPhotoIds.length} / 6</span>
                      </div>
                      <label className={`market-product-photo-upload${itemPhotoIds.length>=6?' is-full':''}`}>
                        <UploadSimple size={20} weight="bold"/>
                        <span>{itemPhotoUploading?(locale==='ID'?'Mengunggah foto...':'Uploading photos...'):(locale==='ID'?'Pilih foto kartu (bisa multi-pilih)':'Select card photos (multi-select supported)')}</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={itemPhotoUploading||itemPhotoIds.length>=6} onChange={event=>{void uploadCardPhotos(event.target.files);event.target.value='';}}/>
                        <small>{locale==='ID'?'Pembeli akan melihat artwork resmi dan foto asli Anda (maks. 6 foto).':'Buyers see both the official card art and your real photos (up to 6).'}</small>
                      </label>
                      {itemPhotoIds.length>0&&(
                        <div className="market-sealed-photos">
                          {itemPhotoIds.map((photoId,index)=>(
                            <div key={photoId} className="market-product-photo-card">
                              <img src={`/api/market/product-photos/${photoId}`} alt={locale==='ID'?`Foto kartu ${index+1}`:`Card photo ${index+1}`}/>
                              <button type="button" className="market-product-photo-remove" aria-label={locale==='ID'?'Hapus foto':'Remove photo'} onClick={()=>setItemPhotoIds(current=>current.filter(id=>id!==photoId))}><X size={13} weight="bold"/></button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className="market-list-button"
                    disabled={itemPhotoUploading||(listingType==='WTA'?(!cardOpenBid||Number(cardOpenBid)<1000):(!itemPrice||Number(itemPrice)<=0))||(listingType==='WTB'&&configuredProductType==='GRADED'&&!wantedGrade.trim())}
                    onClick={addConfiguredCardToBundle}
                  >
                    {editingBundleCard
                      ? (locale==='ID'?'Simpan perubahan kartu':'Save card changes')
                      : !hasBundleItems
                        ? (locale==='ID'?'Lanjut':'Continue')
                        : listingType==='WTB'
                          ? (locale==='ID'?'+ Tambahkan kartu':'+ Add card')
                          : listingType==='WTA'
                            ? (locale==='ID'?'+ Tambahkan ke daftar lelang':'+ Add to auction')
                            : (locale==='ID'?'+ Tambahkan ke paket':'+ Add to bundle')
                    }
                  </button>
                </div>
              </div>
              ):hasBundleItems&&!isAddingAnother?(
              /* VIEW 2: Bundle Review & Publish Form */
              <form className="form-stack" onSubmit={handlePublishListing}>
                <div className="market-sell-bundle">
                  <div className="market-sell-bundle-header">
                    <span>{listingType==='WTB'?(locale==='ID'?'KARTU YANG INGIN DIBELI':'CARDS TO BUY'):(locale==='ID'?'KARTU DALAM LISTING':'CARDS IN THIS LISTING')}</span>
                    <small>{totalBundleQuantity} {locale==='ID'?'kartu':(totalBundleQuantity===1?'card':'cards')}{totalProductQuantity?` + ${totalProductQuantity} ${locale==='ID'?'produk':(totalProductQuantity===1?'product unit':'product units')}`:''}</small>
                  </div>
                  <div className="market-sell-bundle-list">
                    {bundleCards.map(item=>{
                      const label=printingLabel(item.printing.variant,item.printing.set_code,item.printing.printing_code);
                      const displayLabel=label==='Standard'?(locale==='ID'?'Reguler':'Regular'):label;
                      return (
                        <div key={item.id} className="market-sell-bundle-item">
                          <div className="market-sell-bundle-thumb">
                            <CardArt card={item.card} small missingImageAction={(item.card as MarketCard).gameSlug==='pokemon'&&<FeedbackLaunchButton className="pokemon-missing-image-report" request={{initialCategory:'missing-printing',cardCode:item.card.code,printingId:item.printing.id}} title={locale==='ID'?'Laporkan gambar kartu hilang ini':'Report this missing card image'}>{locale==='ID'?'Laporkan':'Report'}</FeedbackLaunchButton>}/>
                          </div>
                          <button
                            type="button"
                            className="market-sell-bundle-details market-sell-bundle-edit-btn"
                            title={locale==='ID'?'Klik untuk edit kartu':'Click to edit card'}
                            onClick={()=>{
                              const next=bundleCards.filter(c=>c.id!==item.id);
                              setBundleCards(next);
                              syncBundleTotals(next,bundleProducts);
                              setConfiguringCard(item.card);
                              setSelectedPrintingId(item.printing.id);
                              setItemQuantity(item.quantity);
                              setItemPrice(String(item.unitAmount));
                              if(item.auction){
                                setCardOpenBid(String(item.auction.startingBid));
                                setAuctionBuyNowPrice(item.auction.buyNowPrice?String(item.auction.buyNowPrice):'');
                                setAuctionIncrement(String(item.auction.minIncrement));
                                setAuctionDurationMode(item.auction.durationMode);
                                setAuctionFixedMode(item.auction.fixedMode);
                                setAuctionFixedHours(item.auction.fixedHours);
                                setAuctionFixedEndsAt(item.auction.fixedEndsAt);
                              }
                              itemPriceEdited.current=true;
                              setItemCondition(item.condition||'NM');
                              setItemInstance(item.instanceId??'');
                              setItemPhotoIds(item.photoIds??[]);
                              setEditingBundleCard(true);
                              setIsAddingAnother(false);
                              void loadCardForConfig(item.card,item.printing.id);
                            }}
                          >
                            <strong>{item.card.name}</strong>
                            <div className="market-sell-bundle-meta">
                              <span>{item.card.code}</span>
                              <span>{displayLabel}</span>
                              <span>{item.card.language??'EN'}</span>
                              {item.productType==='GRADED'?<span className="listing-variant-tag">{item.gradingCompany} {item.grade}</span>:<span className="listing-variant-tag">{item.condition}</span>}
                              {item.productType==='GRADED'&&item.certification&&<span>Cert {item.certification}</span>}
                              {(listingType==='WTS'||listingType==='WTA')&&!item.instanceId&&(
                                <span className="listing-variant-tag" style={{background:'color-mix(in srgb, #e5484d 15%, transparent)',color:'#e5484d'}}>
                                  {locale==='ID'?'Belum ada di koleksi':'Not in Vault'}
                                </span>
                              )}
                            </div>
                          </button>
                          <div className="market-sell-bundle-stepper">
                            <button
                              type="button"
                              onClick={()=>{
                                const next=bundleCards.map(c=>c.id===item.id?{...c,quantity:Math.max(1,c.quantity-1)}:c);setBundleCards(next);syncBundleTotals(next,bundleProducts);
                              }}
                              disabled={item.quantity<=1}
                              aria-label={locale==='ID'?'Kurangi jumlah':'Decrease quantity'}
                            >
                              <Minus size={12}/>
                            </button>
                            <span>{item.quantity}</span>
                            <button
                              type="button"
                              onClick={()=>{
                                const current=bundleCards.find(card=>card.id===item.id);
                                if(!current)return;
                                const sameIdentity=bundleCards.filter(card=>marketCardIdentity(card.card)===marketCardIdentity(current.card)).reduce((sum,card)=>sum+card.quantity,0);
                                const total=bundleCards.reduce((sum,card)=>sum+card.quantity,0);
                                  const maximum=Math.min(current.instanceId?current.availableQuantity:listingLimits.maxCopiesPerCard,listingLimits.maxCopiesPerCard-(sameIdentity-current.quantity),listingLimits.maxListingCopies-(total-current.quantity));
                                const next=bundleCards.map(card=>card.id===item.id?{...card,quantity:Math.min(maximum,card.quantity+1)}:card);setBundleCards(next);syncBundleTotals(next,bundleProducts);
                              }}
                              disabled={item.productType==='GRADED'||item.quantity>=Math.min(item.instanceId?item.availableQuantity:listingLimits.maxCopiesPerCard,listingLimits.maxCopiesPerCard-(bundleCards.filter(card=>marketCardIdentity(card.card)===marketCardIdentity(item.card)).reduce((sum,card)=>sum+card.quantity,0)-item.quantity),listingLimits.maxListingCopies-(totalBundleQuantity-item.quantity))}
                              aria-label={locale==='ID'?'Tambah jumlah':'Increase quantity'}
                            >
                              <Plus size={12}/>
                            </button>
                          </div>
                          <div className="market-sell-bundle-pricing">
                            {listingType==='WTA'&&item.auction?(
                              <>
                                <strong>Open Rp {item.auction.startingBid.toLocaleString(locale==='ID'?'id-ID':'en-US')}</strong>
                                <small>{item.auction.buyNowPrice?`BIN Rp ${item.auction.buyNowPrice.toLocaleString(locale==='ID'?'id-ID':'en-US')}`:(locale==='ID'?`+${(item.auction.minIncrement/1000).toFixed(0)}rb`:`+${(item.auction.minIncrement/1000).toFixed(0)}k step`)}</small>
                              </>
                            ):(
                              <>
                                <strong>Rp {(item.unitAmount*item.quantity).toLocaleString(locale==='ID'?'id-ID':'en-US')}</strong>
                                <small>Rp {item.unitAmount.toLocaleString(locale==='ID'?'id-ID':'en-US')} / {locale==='ID'?'kartu':'card'}</small>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            className="market-sell-bundle-remove"
                            onClick={()=>{
                              const next=bundleCards.filter(c=>c.id!==item.id);setBundleCards(next);syncBundleTotals(next,bundleProducts);
                            }}
                            aria-label={locale==='ID'?'Hapus kartu':'Remove card'}
                          >
                            <Trash size={15}/>
                          </button>
                        </div>
                      );
                    })}
                    {bundleProducts.map(item=><div key={item.id} className="market-sell-bundle-item market-sell-bundle-product">
                      <div className="market-sell-bundle-thumb">{item.photoIds[0]?<img src={`/api/market/product-photos/${item.photoIds[0]}`} alt=""/>:item.catalogProduct?.imageUrl?<img src={item.catalogProduct.imageUrl} alt=""/>:<span aria-hidden="true"/>}</div>
                      <div className="market-sell-bundle-details"><strong>{item.title}</strong><div className="market-sell-bundle-meta"><span>{item.productType==='SEALED'?(locale==='ID'?'Produk TCG':'TCG product'):(locale==='ID'?'Barang lain':'Other item')}</span><span>{item.condition}</span></div></div>
                      <div className="market-sell-bundle-stepper"><button type="button" disabled={item.quantity<=1} aria-label={locale==='ID'?'Kurangi jumlah':'Decrease quantity'} onClick={()=>{const next=bundleProducts.map(product=>product.id===item.id?{...product,quantity:Math.max(1,product.quantity-1)}:product);setBundleProducts(next);setListingPrice(String(bundleCards.reduce((sum,card)=>sum+card.unitAmount*card.quantity,0)+next.reduce((sum,product)=>sum+product.unitAmount*product.quantity,0)));}}><Minus size={12}/></button><span>{item.quantity}</span><button type="button" disabled={totalProductQuantity>=(listingLimits.maxProductStock??10)} aria-label={locale==='ID'?'Tambah jumlah':'Increase quantity'} onClick={()=>{const next=bundleProducts.map(product=>product.id===item.id?{...product,quantity:product.quantity+1}:product);setBundleProducts(next);setListingPrice(String(bundleCards.reduce((sum,card)=>sum+card.unitAmount*card.quantity,0)+next.reduce((sum,product)=>sum+product.unitAmount*product.quantity,0)));}}><Plus size={12}/></button></div>
                      <div className="market-sell-bundle-pricing"><strong>Rp {(item.unitAmount*item.quantity).toLocaleString('id-ID')}</strong><small>Rp {item.unitAmount.toLocaleString('id-ID')} / {locale==='ID'?'unit':'item'}</small></div>
                      <button type="button" className="market-sell-bundle-remove" onClick={()=>{const next=bundleProducts.filter(product=>product.id!==item.id);setBundleProducts(next);setListingPrice(String(bundleCards.reduce((sum,card)=>sum+card.unitAmount*card.quantity,0)+next.reduce((sum,product)=>sum+product.unitAmount*product.quantity,0)));}} aria-label={locale==='ID'?'Hapus produk':'Remove product'}><Trash size={15}/></button>
                    </div>)}
                  </div>
                  <p className="market-bundle-limit-note">{locale==='ID'?`Maksimal ${listingLimits.maxListingCopies} kartu dan ${listingLimits.maxProductStock??10} unit produk dalam satu listing. Maksimal ${listingLimits.maxCopiesPerCard} salinan untuk kartu yang sama.`:`Up to ${listingLimits.maxListingCopies} cards and ${listingLimits.maxProductStock??10} product units in one listing. Up to ${listingLimits.maxCopiesPerCard} copies of each card.`}</p>
                  <button
                    type="button"
                    className="market-sell-add-card-btn"
                    onClick={()=>{
                      setCardSearch('');
                      setConfiguringCard(null);
                      setEditingBundleCard(false);
                      setIsAddingAnother(true);
                      setSearchSource('catalog');
                      setListingGameScope('all');
                    }}
                  >
                    <Plus size={14}/>
                    <span>{locale==='ID'?'Tambah kartu lain':'Add another card'}</span>
                  </button>
                  {listingType==='WTS'&&<button type="button" className="market-sell-add-card-btn" onClick={()=>setSealedMode(true)}><Plus size={14}/><span>{locale==='ID'?'Tambah produk atau barang':'Add a product or other item'}</span></button>}
                </div>
                {listingType==='WTA'&&bundleCards.length>1&&(
                  <div className="market-auction-bundle-mode">
                    <div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Mode lelang bundel':'Bundle auction mode'}>
                      <button type="button" className={auctionBundleMode==='separate'?'is-active':''} aria-pressed={auctionBundleMode==='separate'} onClick={()=>setAuctionBundleMode('separate')}>{locale==='ID'?'Listing terpisah':'Separate listings'}</button>
                      <button type="button" className={auctionBundleMode==='multi'?'is-active':''} aria-pressed={auctionBundleMode==='multi'} onClick={()=>setAuctionBundleMode('multi')}>{locale==='ID'?'1 listing multi-kartu':'1 multi-card listing'}</button>
                      <button type="button" className={auctionBundleMode==='lot'?'is-active':''} aria-pressed={auctionBundleMode==='lot'} onClick={()=>setAuctionBundleMode('lot')}>{locale==='ID'?'1 lot gabungan':'1 combined lot'}</button>
                    </div>
                    <p className="market-bundle-limit-note">
                      {auctionBundleMode==='separate'
                        ?(locale==='ID'?`Setiap kartu di atas akan diterbitkan sebagai ${bundleCards.length} listing lelang terpisah.`:`Each card above will be published as ${bundleCards.length} separate auction listings.`)
                        :auctionBundleMode==='multi'
                          ?(locale==='ID'?'Semua kartu diterbitkan dalam 1 halaman listing, dan pembeli dapat memasang bid terpisah pada setiap kartu.':'All cards are published in 1 listing page, and buyers can bid independently on each card.')
                          :(locale==='ID'?'Semua kartu dilelang bersama dalam 1 lot dengan satu Open Bid, Buy Out, dan timer bersama.':'All cards are auctioned together as 1 lot with one shared Open Bid, Buy Out, and timer.')}
                    </p>
                  </div>
                )}
                {!(listingType==='WTA'&&bundleCards.length>1&&auctionBundleMode==='separate')&&(
                <label>
                  {locale==='ID'?'Judul listing':'Listing title'}
                  <input
                    value={listingTitle}
                    onChange={event=>setListingTitle(event.target.value)}
                    minLength={3}
                    maxLength={100}
                    required
                  />
                </label>
                )}
                {listingType!=='WTA'&&<MarketPriceMode value={listingNegotiable} onChange={setListingNegotiable} language={locale}/>}
                {listingType==='WTS'&&(
                  <label style={{display:'flex',flexDirection:'row',alignItems:'flex-start',gap:'9px',padding:'10px 12px',border:'1px solid var(--line)',borderRadius:'9px',background:'var(--surface)',cursor:'pointer'}}>
                    <input type="checkbox" checked={sellerCoversBuyerFee} onChange={event=>setSellerCoversBuyerFee(event.target.checked)} style={{width:'16px',height:'16px',minHeight:'16px',flexShrink:0,marginTop:'2px',accentColor:'var(--accent)'}}/>
                    <span style={{display:'grid',gap:'2px'}}>
                      <strong style={{fontSize:'12.5px',color:'var(--ink)'}}>{locale==='ID'?'Tanggung biaya layanan pembeli (0% Biaya Pembeli)':'Cover buyer service fee (0% Buyer Fee badge)'}</strong>
                      <small style={{fontSize:'11px',color:'var(--muted)',lineHeight:1.35}}>{locale==='ID'?`Pembeli melihat Rp 0 biaya layanan saat checkout. Biaya pembeli (${LISTING_POLICIES.free.commissionPercent}%, min. Rp 2.000) dipotong dari hasil penjualan Anda.${enteredListingTotal>0&&sellerCoversBuyerFee?` Tambahan biaya: hingga IDR ${estimatedCoveredBuyerFee.toLocaleString('en-US')} (perkiraan hasil bersih: IDR ${Math.max(0,enteredListingTotal-estimatedSellerFee-estimatedCoveredBuyerFee).toLocaleString('en-US')}).`:''}`:`Buyers see Rp 0 service fee at checkout. Buyer fee (up to ${LISTING_POLICIES.free.commissionPercent}%, min. Rp 2,000) is deducted from your proceeds.${enteredListingTotal>0&&sellerCoversBuyerFee?` Extra deduction: up to IDR ${estimatedCoveredBuyerFee.toLocaleString('en-US')} (est. net proceeds: IDR ${Math.max(0,enteredListingTotal-estimatedSellerFee-estimatedCoveredBuyerFee).toLocaleString('en-US')}).`:''}`}</small>
                    </span>
                  </label>
                )}
                {listingType==='WTA'&&(bundleCards.length===1||auctionBundleMode==='lot')&&(
                  <div className="market-auction-config">
                    <div className="form-row">
                      <label>
                        <span>{locale==='ID'?'Harga Buy Out / BIN (opsional, IDR)':'Buy Out / BIN price (optional, IDR)'}</span>
                        <IdrInput
                          value={auctionBuyNowPrice}
                          onValueChange={setAuctionBuyNowPrice}
                          placeholder={locale==='ID'?'Kosongkan jika tanpa Buy Out':'Leave blank for auction-only'}
                        />
                      </label>
                      <label>
                        <span>{locale==='ID'?'Kelipatan bid minimal (IDR)':'Minimum bid increment (IDR)'}</span>
                        <IdrInput
                          value={auctionIncrement}
                          onValueChange={setAuctionIncrement}
                          required
                        />
                      </label>
                    </div>
                    <div className="form-row">
                      <div className="market-partner-field">
                        <span>{locale==='ID'?'Aturan berakhir lelang':'Auction end rule'}</span>
                        <Select value={auctionDurationMode} onValueChange={v=>setAuctionDurationMode(v as 'ROLLING_24H'|'ROLLING_48H'|'FIXED')}>
                          <SelectTrigger className="market-product-select-trigger"><SelectValue/></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ROLLING_24H">{locale==='ID'?'24 jam setelah bid terakhir':'24h after last bid'}</SelectItem>
                            <SelectItem value="ROLLING_48H">{locale==='ID'?'48 jam setelah bid terakhir':'48h after last bid'}</SelectItem>
                            <SelectItem value="FIXED">{locale==='ID'?'Waktu akhir tetap':'Fixed end time'}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    {auctionDurationMode==='FIXED'&&(
                      <div className="market-auction-fixed-box">
                        <div className="market-category-switch market-sealed-kind-switch" role="group" aria-label={locale==='ID'?'Jenis waktu akhir':'End time mode'}>
                          <button type="button" className={auctionFixedMode==='preset'?'is-active':''} aria-pressed={auctionFixedMode==='preset'} onClick={()=>setAuctionFixedMode('preset')}>{locale==='ID'?'Durasi cepat':'Quick duration'}</button>
                          <button type="button" className={auctionFixedMode==='custom'?'is-active':''} aria-pressed={auctionFixedMode==='custom'} onClick={()=>setAuctionFixedMode('custom')}>{locale==='ID'?'Tanggal & jam':'Date & time'}</button>
                        </div>
                        {auctionFixedMode==='preset'?(
                          <div className="market-partner-field">
                            <span>{locale==='ID'?'Durasi lelang (jam)':'Auction duration (hours)'}</span>
                            <Select value={auctionFixedHours} onValueChange={setAuctionFixedHours}>
                              <SelectTrigger className="market-product-select-trigger"><SelectValue/></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="24">{locale==='ID'?'24 jam':'24 hours'}</SelectItem>
                                <SelectItem value="48">{locale==='ID'?'48 jam (2 hari)':'48 hours (2 days)'}</SelectItem>
                                <SelectItem value="72">{locale==='ID'?'72 jam (3 hari)':'72 hours (3 days)'}</SelectItem>
                                <SelectItem value="168">{locale==='ID'?'168 jam (7 hari)':'168 hours (7 days)'}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        ):(
                          <label>
                            <span>{locale==='ID'?'Tanggal & jam berakhir':'End date & time'}</span>
                            <input
                              type="datetime-local"
                              step="1"
                              value={auctionFixedEndsAt}
                              onChange={event=>setAuctionFixedEndsAt(event.target.value)}
                              required
                            />
                            <small>{locale==='ID'?'Minimal 1 jam dan maksimal 30 hari dari sekarang.':'Minimum 1 hour and up to 30 days from now.'}</small>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {listingType==='WTA'&&(
                  <div className="market-global-scope-box">
                    <div className="market-global-scope-row">
                      <label>
                        <span>{locale==='ID'?'Waktu mulai lelang':'Auction start timing'}</span>
                        <select
                          value={auctionStartMode}
                          onChange={event=>setAuctionStartMode(event.target.value==='scheduled'?'scheduled':'immediate')}
                        >
                          <option value="immediate">{locale==='ID'?'Mulai sekarang (langsung aktif)':'Start immediately (live now)'}</option>
                          <option value="scheduled">{locale==='ID'?'Jadwalkan mulai nanti (Upcoming)':'Schedule start (Upcoming)'}</option>
                        </select>
                      </label>
                      {auctionStartMode==='scheduled'&&(
                        <label>
                          <span>{locale==='ID'?'Tanggal & jam mulai':'Scheduled start date & time'}</span>
                          <input
                            type="datetime-local"
                            step="1"
                            value={auctionStartsAt}
                            onChange={event=>setAuctionStartsAt(event.target.value)}
                            required
                          />
                          <small className="market-auction-schedule-hint">
                            {locale==='ID'
                              ?'Maksimal jadwal mulai: 24 jam (Gratis), 14 hari (Pro Bulanan), atau 30 hari (Pro Tahunan).'
                              :'Schedule window: up to 24h (Free), 14d (Pro Monthly), or 30d (Pro Annual).'}
                          </small>
                        </label>
                      )}
                    </div>
                  </div>
                )}
                {/* Global / USD trade scope hidden while focusing on IDR market
                <div className="market-global-scope-box">
                  <div className="market-global-scope-row">
                    <label>
                      <span>{locale==='ID'?'Cakupan Wilayah':'Trade Scope'}</span>
                      <select
                        value={listingTradeScope}
                        onChange={event=>{
                          const next=event.target.value as TradeScope;
                          setListingTradeScope(next);
                          if(next==='GLOBAL_ONLY')setListingCurrency('USD');
                          else if(next==='ID_ONLY')setListingCurrency('IDR');
                        }}
                      >
                        <option value="ID_ONLY">{tradeScopeLabel('ID_ONLY',locale)}</option>
                        <option value="BOTH">{tradeScopeLabel('BOTH',locale)}</option>
                        <option value="GLOBAL_ONLY">{tradeScopeLabel('GLOBAL_ONLY',locale)}</option>
                      </select>
                    </label>
                    <label>
                      <span>{locale==='ID'?'Mata uang dasar':'Base currency'}</span>
                      <select
                        value={listingCurrency}
                        disabled={listingTradeScope==='ID_ONLY'}
                        onChange={event=>setListingCurrency(event.target.value as MarketCurrency)}
                      >
                        <option value="IDR">IDR (Rp)</option>
                        <option value="USD">USD ($)</option>
                      </select>
                    </label>
                  </div>
                  {(listingTradeScope==='GLOBAL_ONLY'||listingTradeScope==='BOTH')&&(
                    <div className="market-global-scope-row">
                      <label>
                        <span>{locale==='ID'?`Ongkir Internasional Flat (${listingCurrency})`:`International Flat-Rate Shipping (${listingCurrency})`}</span>
                        <input
                          type="number"
                          min={0}
                          step={listingCurrency==='USD'?'0.5':'1000'}
                          value={intlShippingFee}
                          onChange={event=>setIntlShippingFee(event.target.value)}
                          placeholder={listingCurrency==='USD'?'15.00':'250000'}
                        />
                      </label>
                      <label>
                        <span>{locale==='ID'?'Kurir / Catatan Pengiriman Global':'Global Courier / Shipping Note'}</span>
                        <input
                          type="text"
                          maxLength={240}
                          value={intlShippingNote}
                          onChange={event=>setIntlShippingNote(event.target.value)}
                          placeholder={locale==='ID'?'Contoh: DHL / EMS Tracked (5–10 hari)':'e.g. DHL / EMS Tracked (5–10 days)'}
                        />
                      </label>
                    </div>
                  )}
                </div>
                */}
                <div className="form-row market-review-listing-inputs">
                  {!(listingType==='WTA'&&bundleCards.length>1&&auctionBundleMode!=='lot')&&(
                  <label className="market-review-price-label">
                    <span>{listingType==='WTA'?(locale==='ID'?'Open Bid / Bid Awal (IDR)':'Open Bid / Starting Bid (IDR)'):listingType==='WTB'?(locale==='ID'?'Total anggaran (IDR)':'Total budget (IDR)'):(locale==='ID'?'Total harga listing (IDR)':'Total listing price (IDR)')}</span>
                    <div className="market-currency-input-wrap">
                      <span className="market-currency-badge">IDR</span>
                      <IdrInput
                        value={listingPrice}
                        onValueChange={setListingPrice}
                        placeholder="0"
                        required
                      />
                    </div>
                  </label>
                  )}
                  {listingType==='WTB'?(
                    <label className="market-request-city-label">
                      <span>{locale==='ID'?'Kota pengiriman':'Delivery city'}</span>
                      <div className="market-request-city-field">
                        <span className={buyerCity?'':'is-empty'}>
                          <MapPin size={14} className="market-city-pin-icon" aria-hidden="true"/>
                          <span>{buyerCity|| (locale==='ID'?'Belum ada alamat pengiriman':'No delivery address saved')}</span>
                        </span>
                        <button type="button" className="market-request-city-change" onClick={()=>{setProfileQuickTab('delivery');setQuickPanel('profile')}}>
                          {buyerCity?(locale==='ID'?'Ubah alamat':'Change address'):(locale==='ID'?'Tambah alamat':'Add address')}
                        </button>
                      </div>
                    </label>
                  ):(
                    <label className="market-origin-city-label">
                      <span>{locale==='ID'?'Dikirim dari':'Ships from'}</span>
                      <div className="market-origin-city-field">
                        <span className={listingCity?'':'is-empty'}>
                          <MapPin size={14} className="market-city-pin-icon" aria-hidden="true"/>
                          <span>{listingCity||(locale==='ID'?'Belum ada alamat asal':'No origin address saved')}</span>
                        </span>
                        <button type="button" className="market-origin-city-change" onClick={()=>{setProfileQuickTab('delivery');setQuickPanel('profile')}}>
                          {listingCity?(locale==='ID'?'Ubah alamat':'Change address'):(locale==='ID'?'Atur alamat':'Set address')}
                        </button>
                      </div>
                    </label>
                  )}
                </div>
                <div className="market-review-listing-notes">
                  {listingType!=='WTA'?(
                    <>
                      <span className="market-review-sum-note">
                        {locale==='ID'?`Total akumulasi satuan: IDR ${totalCalculatedUnitSum.toLocaleString('en-US')}`:`Calculated sum: IDR ${totalCalculatedUnitSum.toLocaleString('en-US')}`}
                      </span>
                      {listingType==='WTS'&&enteredListingTotal>0&&<span className="market-sell-fee-estimate">{locale==='ID'?`Biaya layanan Market ${listingFeePercent}%: IDR ${estimatedSellerFee.toLocaleString('en-US')}${estimatedCoveredBuyerFee>0?` + tanggung biaya pembeli maks. IDR ${estimatedCoveredBuyerFee.toLocaleString('en-US')}`:''} - perkiraan hasil penjualan IDR ${Math.max(0,enteredListingTotal-estimatedSellerFee-estimatedCoveredBuyerFee).toLocaleString('en-US')}`:`Market service fee ${listingFeePercent}%: IDR ${estimatedSellerFee.toLocaleString('en-US')}${estimatedCoveredBuyerFee>0?` + covered buyer fee up to IDR ${estimatedCoveredBuyerFee.toLocaleString('en-US')}`:''} - estimated proceeds IDR ${Math.max(0,enteredListingTotal-estimatedSellerFee-estimatedCoveredBuyerFee).toLocaleString('en-US')}`}</span>}
                    </>
                  ):(
                    <>
                      {(auctionBundleMode!=='lot'&&bundleCards.length>1)?(
                        <span className="market-sell-fee-estimate">
                          {locale==='ID'
                            ?`Biaya layanan Market ${listingFeePercent}% dihitung dari harga bid menang (atau Buy Out) masing-masing lelang.`
                            :`Market service fee ${listingFeePercent}% applies to each auction's final winning bid (or Buy Out price).`}
                        </span>
                      ):(
                        enteredListingTotal>0&&(
                          <span className="market-sell-fee-estimate">
                            {locale==='ID'
                              ?`Biaya layanan Market ${listingFeePercent}%: mulai IDR ${estimatedSellerFee.toLocaleString('en-US')} pada Open Bid (perkiraan hasil mulai IDR ${(enteredListingTotal-estimatedSellerFee).toLocaleString('en-US')})${Number(auctionBuyNowPrice)>0?` - atau IDR ${(Number(auctionBuyNowPrice)-calculateSellerServiceFee(Number(auctionBuyNowPrice),listingFeePercent)).toLocaleString('en-US')} jika Buy Out IDR ${Number(auctionBuyNowPrice).toLocaleString('en-US')}`:''}`
                              :`Market service fee ${listingFeePercent}%: from IDR ${estimatedSellerFee.toLocaleString('en-US')} on Open Bid (estimated proceeds from IDR ${(enteredListingTotal-estimatedSellerFee).toLocaleString('en-US')})${Number(auctionBuyNowPrice)>0?` - or IDR ${(Number(auctionBuyNowPrice)-calculateSellerServiceFee(Number(auctionBuyNowPrice),listingFeePercent)).toLocaleString('en-US')} if bought out at IDR ${Number(auctionBuyNowPrice).toLocaleString('en-US')}`:''}`}
                          </span>
                        )
                      )}
                    </>
                  )}
                  <small className="market-review-city-hint">
                    {listingType==='WTB'
                      ?(buyerCity?(locale==='ID'?'Diambil dari alamat pengiriman Anda.':'From your saved delivery address.'):(locale==='ID'?'Tambahkan alamat untuk memilih kota pengiriman.':'Add a delivery address to set your delivery city.'))
                      :(listingCity?(locale==='ID'?'Diambil dari alamat asal pengiriman Anda.':'From your saved seller origin address.'):(locale==='ID'?'Atur alamat pengiriman untuk menentukan kota asal.':'Set your delivery address to select your shipping origin.'))}
                  </small>
                </div>
                {saveError&&<p role="alert" className="error-text">{saveError}</p>}
                <button className="market-list-button" disabled={busy||!hasBundleItems||(listingType==='WTB'&&!buyerCity)}>
                  {busy
                    ?(locale==='ID'?'Mempublikasikan...':'Publishing...')
                    :(listingType==='WTS'||listingType==='WTA')&&bundleCards.some(it=>!it.instanceId)
                      ?(locale==='ID'?'Simpan ke koleksi & publikasikan':'Save to Vault & Publish')
                      :listingType==='WTA'?(auctionBundleMode==='separate'&&bundleCards.length>1?(locale==='ID'?`Mulai ${bundleCards.length} lelang`:`Start ${bundleCards.length} auctions`):(locale==='ID'?'Mulai lelang':'Start auction')):listingType==='WTB'?(locale==='ID'?'Kirim permintaan':'Post request'):(locale==='ID'?'Publikasikan listing':'Publish listing')
                  }
                </button>
              </form>
            ):(
              /* VIEW 3: Card Search & Vault Picker Step */
              <div>
                {hasBundleItems&&(
                  <button
                    type="button"
                    className="listing-change-card-btn"
                    style={{width:'fit-content',marginBottom:12}}
                    onClick={()=>setIsAddingAnother(false)}
                  >
                    <ArrowLeft size={13}/>
                    <span>{locale==='ID'?'Kembali ke rincian listing':'Back to listing details'}</span>
                  </button>
                )}
                {/* Keep card source and game scope together as one toolbar. */}
                <div className="market-card-picker-switch-row">
                {(listingType==='WTS'||listingType==='WTA')&&(data?.collection?.length??0)>0&&(
                  <div className="market-sell-source-toggle" role="group" aria-label={locale==='ID'?'Sumber kartu':'Card source'}>
                    <button
                      type="button"
                      className={searchSource==='catalog'?'active':''}
                      onClick={()=>setSearchSource('catalog')}
                      aria-pressed={searchSource==='catalog'}
                    >
                      <Search size={14}/>
                      <span>{locale==='ID'?'Cari di Katalog':'Search Catalog'}</span>
                    </button>
                    <button
                      type="button"
                      className={searchSource==='vault'?'active':''}
                      onClick={()=>setSearchSource('vault')}
                      aria-pressed={searchSource==='vault'}
                    >
                      <WalletCards size={14}/>
                      <span>{locale==='ID'?'Dari Vault':'From My Vault'}</span>
                    </button>
                  </div>
                )}
                {listingType==='WTB'&&<div className="market-sell-source-toggle" role="group" aria-label={locale==='ID'?'Sumber kartu':'Card source'}>
                  <button type="button" className={searchSource==='catalog'?'active':''} onClick={()=>setSearchSource('catalog')} aria-pressed={searchSource==='catalog'}><Search size={14}/><span>{locale==='ID'?'Cari di Katalog':'Search Catalog'}</span></button>
                  <button type="button" className={searchSource==='wishlist'?'active':''} onClick={()=>setSearchSource('wishlist')} aria-pressed={searchSource==='wishlist'}><WalletCards size={14}/><span>{locale==='ID'?'Dari Wishlist':'From Wishlist'}</span></button>
                </div>}
                <div className="market-category-switch market-listing-game-scope" role="group" aria-label={locale==='ID'?'Game kartu':'Card game'}>
                  <button
                    type="button"
                    data-game-scope="one-piece"
                    className={listingGameScope==='one-piece'||listingGameScope==='all'?'is-active':''}
                    aria-label="One Piece Card Game"
                    title="One Piece Card Game"
                    aria-pressed={listingGameScope==='one-piece'||listingGameScope==='all'}
                    onClick={()=>{
                      if(listingGameScope==='all')setListingGameScope('pokemon');
                      else if(listingGameScope==='pokemon')setListingGameScope('all');
                    }}
                  >
                    <MarketGameMark gameSlug="one-piece"/>
                  </button>
                  <button
                    type="button"
                    data-game-scope="pokemon"
                    className={listingGameScope==='pokemon'||listingGameScope==='all'?'is-active':''}
                    aria-label="Pokémon Trading Card Game"
                    title="Pokémon Trading Card Game"
                    aria-pressed={listingGameScope==='pokemon'||listingGameScope==='all'}
                    onClick={()=>{
                      if(listingGameScope==='all')setListingGameScope('one-piece');
                      else if(listingGameScope==='one-piece')setListingGameScope('all');
                    }}
                  >
                    <MarketGameMark gameSlug="pokemon"/>
                  </button>
                </div>
                </div>
                {listingType==='WTS'&&!hasBundleItems&&(data?.collection?.length??0)>0&&<button type="button" className="market-sell-bundle-trigger" onClick={()=>{configLoadVersion.current++;setOpen(false);window.setTimeout(()=>setBulkListingOpen(true),0)}} aria-haspopup="dialog">
                  <Cards size={16}/><span>{locale==='ID'?'Buat listing dari Vault':'Build a listing from Vault'}</span><small>{locale==='ID'?'Pilih beberapa kartu sekaligus':'Select several cards at once'}</small><ArrowRight size={16}/>
                </button>}
                {searchSource==='wishlist'&&listingType==='WTB'?<WishlistCardPicker items={data?.wishlist??[]} gameSlug={listingGameScope} value={cardSearch} onChange={setCardSearch} onSelect={card=>loadCardForConfig(card)} locale={locale}/>:searchSource==='vault'&&(data?.collection?.length??0)>0?(
                  <VaultCardPicker
                    items={data!.collection.map(copy=>({...copy,quantity:Math.max(0,copy.quantity-(copy.listedQuantity??0)-bundleCards.filter(item=>item.instanceId===copy.id).reduce((sum,item)=>sum+item.quantity,0))}))}
                    onSelect={(card,instanceId,qty,cond)=>loadCardForConfig(card,instanceId,qty,cond)}
                    locale={locale}
                    gameSlug={listingGameScope}
                  />
                ):(
                  <CardSearch
                    value={cardSearch}
                    onChange={setCardSearch}
                    onSelect={card=>loadCardForConfig(card)}
                    onAddToVault={card=>{setMarketVaultCard(card);setMarketVaultOpen(true);}}
                    locale={locale}
                    wanted={listingType==='WTB'}
                    gameSlug={listingGameScope}
                  />
                )}
              </div>
            )}
            </>}
          </div>
        </DialogContent>
      </Dialog>
      {bulkListingOpen&&<BulkListingModal open={bulkListingOpen} onClose={wasPublished=>{setBulkListingOpen(false);if(!wasPublished)setOpen(true)}} language={locale} stacks={groupVaultStacks((data?.collection??[]).map(item=>enrichCollectionItem(item,new Set())))} onPublished={async()=>{await refresh();await refreshAccount()}}/>}
      {publishedShare&&<ShareButton title={publishedShare.title} listingId={publishedShare.id} path={listingHref(publishedShare)} cards={publishedShare.cards.map(item=>({card:printingToCard(item.card,item.printing),printingId:item.printing.id,quantity:item.quantity,condition:item.condition,unitAmount:item.unitAmount,productType:item.productType,gradingCompany:item.gradingCompany,grade:item.grade,certification:item.certification,photoUrls:item.photoIds?.map(photoId=>`/api/market/product-photos/${photoId}`),...(item.productType==='GRADED'?{slabLabel:{setCode:item.printing.set_code??item.card.setCode,language:item.printing.language??item.card.language,number:(item.printing.printing_code??item.card.code??'').match(/(\d+[A-Z]?)$/i)?.[1],rarity:item.printing.rarity??item.card.rarity,labelStyle:item.slabLabelStyle??'standard'}}:{})}))} subtitle={locale==='ID'?`${publishedShare.cards.reduce((sum,item)=>sum+item.quantity,0)} kartu${publishedShare.productUnits?` + ${publishedShare.productUnits} produk`:''}`:`${publishedShare.cards.reduce((sum,item)=>sum+item.quantity,0)} cards${publishedShare.productUnits?` + ${publishedShare.productUnits} products`:''}`} listingInfo={{seller:publishedShare.seller,city:publishedShare.city,expiresAt:publishedShare.expiresAt,timeZone:publishedShare.timeZone}} price={publishedShare.type==='WTA'?(locale==='ID'?`Open bid mulai ${formatMoney(publishedShare.price,'IDR')}`:`Open bid from ${formatMoney(publishedShare.price,'IDR')}`):formatMoney(publishedShare.price,'IDR')} openOnMount hideTrigger onOpenChange={open=>{if(!open)setPublishedShare(null)}}/>}

      {data&&<MarketQuickPanel panel={accountPanel??quickPanel} onOpenChange={open=>{if(!open){setAccountPanel(null);setQuickPanel(null);setProfileQuickEditDeliveryAddress(false)}}} onPanelChange={next=>{if(next==='listings'||next==='offers'||next==='orders'||next==='saved'){setQuickPanel(null);setAccountPanel(next)}else{setAccountPanel(null);setQuickPanel(next)}}} onCreateListing={()=>{setAccountPanel(null);setQuickPanel(null);beginListing()}} locale={locale} account={data} activityCounts={activityCounts} initialOrderId={modalOnly?null:searchParams.get('order')} initialConversationId={modalOnly?null:searchParams.get('conversation')} initialProfileTab={profileQuickTab} initialEditDeliveryAddress={profileQuickEditDeliveryAddress} onRefresh={async()=>{await Promise.all([refreshAccount(),refresh()])}} onSaved={async()=>{await refreshAccount();setAccountPanel(null);setQuickPanel(null)}}/>}
      <AddEditItemModal
        key={`${marketVaultCard?.id??'market-card'}-${marketVaultOpen?'open':'closed'}`}
        open={marketVaultOpen}
        onClose={()=>{setMarketVaultOpen(false);setMarketVaultCard(null);}}
        onSaved={async()=>{if(data)await refreshAccount();}}
        initialCard={marketVaultCard??undefined}
        isAnonymous={!data}
        language={locale}
        gameSlug={(marketVaultCard as MarketCard|null)?.gameSlug??(/^PK-/i.test(marketVaultCard?.code??'')?'pokemon':listingGameScope==='pokemon'?'pokemon':'one-piece')}
      />
      {/* Collection Form modal for syncing unowned draft card with Vault */}
      <MarketPartnerDialog open={partnerOpen} onOpenChange={setPartnerOpen} locale={locale}/>
      {collectionCardTarget&&(
        <CollectionForm
          key={collectionCardTarget.printing.id}
          printingId={collectionCardTarget.printing.id}
          catalogCard={collectionCardTarget.card}
          previewCard={collectionCardTarget.card}
          name={`${collectionCardTarget.card.name} (${collectionCardTarget.card.language||'EN'})`}
          submitLabel={locale==='ID'?'Simpan ke koleksi & lanjut':'Save to Vault & Continue'}
          language={locale}
          gameSlug={(collectionCardTarget.card as MarketCard).gameSlug??'one-piece'}
          open={collectionOpen}
          onClose={()=>{
            setCollectionOpen(false);
            setCollectionCardTarget(null);
          }}
          onSaved={afterVaultSave}
        />
      )}
    </main>
  );
}
