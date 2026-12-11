'use client';

import {localeHref} from '@/lib/locale-path';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import Link from '@/components/ui/localized-link';
import {ArrowRightIcon as ArrowRight,BookmarkSimpleIcon as Bookmark,CardsIcon as VaultIcon,ChatCircleDotsIcon as OffersIcon,CheckIcon as Check,ClipboardTextIcon as ListingsIcon,CoinsIcon as Coins,CrownSimpleIcon as Crown,HeartIcon as Heart,MapPinIcon as MapPin,MegaphoneIcon as Megaphone,PencilSimpleIcon as Pencil,PlusIcon as Plus,ShoppingBagIcon as OrdersIcon,SignOutIcon as SignOut,TagIcon as Tag,TruckIcon as Truck,UserIcon as User,WalletIcon as Wallet} from '@phosphor-icons/react';
import {toast} from 'sonner';
import {api,type AccountState} from '@/lib/client';
import {authClient} from '@/lib/auth-client';
import {MARKET_ACTIVITY_REWARDS,type MarketActivityAction} from '@/lib/market-activity';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {SavedListings} from './market-saved';
import {ListingsTab} from './vault/tabs/listings-tab';
import {OffersTab} from './vault/tabs/offers-tab';
import {OrdersTab} from './vault/tabs/orders-tab';
import {AddEditItemModal} from './vault/modals/add-edit-item-modal';
import {enrichCollectionItem} from './vault/vault-utils';
import {vaultPublicCardHref,vaultPublicCardReference} from './vault/views/vault-slot-meta-identity';
import type {EnrichedCollectionItem} from './vault/types';
import {CardArt} from './card-art';
import {VivreQrisCard,VivrePaymentDetailsSkeleton,VivrePaymentCountdown} from './vivre-qris-card';
import {WishlistTab} from './vault/tabs/wishlist-tab';
import {formatDeliveryAddress} from '@/lib/market/address-format';
import {MarketActivityEmpty} from './vault/tabs/market-activity-state';
import {PayoutChannelLogo,PayoutChannelPicker} from './payout-channel-picker';
import {PhoneInput} from '@/components/tcg/phone-input';
import {MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL} from '@/lib/market/policy';
import {MapPicker} from './map-picker';
import {enabledShippingCouriers} from '@/lib/shipping/couriers';
import {INDONESIAN_REGIONS,getCities,getDistricts,getSubdistricts} from '@/lib/indonesia-areas';
import {formatDateTimeWithOffset} from '@/components/tcg/market-timestamp';
import {MarketPaymentMethodPicker,defaultPaymentOptions,estimatePaymentFee,preferredPaymentOption,paymentInstrumentLabel,type PaymentMethod,type PaymentOption} from '@/components/tcg/market-payment-method-picker';
import {PaymentSupportActions} from '@/components/tcg/payment-support-actions';
import {MarketIntroOfferProgress} from '@/components/tcg/market-intro-offer-progress';
import {MarketMembershipComparison} from '@/components/tcg/market-membership-comparison';
import {ProfileSocialsPanel} from '@/components/tcg/profile-socials-panel';
import {IdrInput} from '@/components/ui/idr-input';
import {computePayoutFee} from '@/lib/market/payout-settlement';
import {CREDIT_TOPUP_PACKAGES,USD_CREDIT_TOPUP_PACKAGES} from '@/lib/market/credits';
import {USD_PRO_PRICING} from '@/lib/market/global';

export type MarketAccountPanel='listings'|'offers'|'orders'|'saved'|'vault'|'wishlist'|'profile';
type ActivityCounts={listings:number;offers:number;orders:number};
const sections:[MarketAccountPanel,string,string,typeof ListingsIcon][]=[
  ['listings','My listings','Listing saya',ListingsIcon],
  ['offers','Offers','Penawaran',OffersIcon],
  ['orders','Orders','Pesanan',OrdersIcon],
  ['saved','Saved','Tersimpan',Bookmark],
  ['vault','Vault','Vault',VaultIcon],
  ['wishlist','Wishlist','Wishlist',Heart],
  ['profile','Profile','Profil',User],
];

export function MarketQuickPanel({panel,onOpenChange,onPanelChange,locale,account,activityCounts,onSaved,onRefresh=()=>{},onCreateListing,onSignOut,initialOrderId,initialConversationId,initialProfileTab='account',initialEditDeliveryAddress=false}:{panel:MarketAccountPanel|null;onOpenChange:(open:boolean)=>void;onPanelChange:(panel:MarketAccountPanel)=>void;locale:'EN'|'ID';account:AccountState;activityCounts:ActivityCounts;onSaved:()=>Promise<void>|void;onRefresh?:()=>Promise<void>|void;onCreateListing:()=>void;onSignOut?:()=>void;initialOrderId?:string|null;initialConversationId?:string|null;initialProfileTab?:ProfileQuickTab;initialEditDeliveryAddress?:boolean}){
  const [editorOpen,setEditorOpen]=useState(false);
  const [editingItem,setEditingItem]=useState<EnrichedCollectionItem|null>(null);
  const profile=account.profile;
  const choose=(value:MarketAccountPanel)=>onPanelChange(value);
  const handleSignOut=onSignOut??(async()=>{try{const result=await authClient.signOut();if(result.error)throw result.error;window.location.assign(locale==='ID'?'/id/market':'/market')}catch(error){toast.error(error instanceof Error&&error.message?error.message:locale==='ID'?'Gagal keluar. Coba lagi.':'Could not sign out. Please try again.')}});
  return <><Dialog open={Boolean(panel)} onOpenChange={onOpenChange}><DialogContent className="market-account-dialog market-account-unified">
    <header className="market-account-unified-heading">
      <div className="market-account-unified-avatar">{String(profile.display_name??profile.username??'V').slice(0,1).toUpperCase()}</div>
      <div><DialogHeader><DialogTitle>{String(profile.display_name||(locale==='ID'?'Akun':'Account'))}</DialogTitle><DialogDescription>@{String(profile.username??'')}</DialogDescription></DialogHeader></div>
      {String(profile.tier??'free').toLowerCase()==='pro'&&<span className="market-pro-user-badge"><Crown size={13} weight="fill"/>Pro</span>}
      <button type="button" className="market-account-header-signout" onClick={()=>void handleSignOut()}><SignOut size={16}/>{locale==='ID'?'Keluar':'Sign out'}</button>
    </header>
    <nav className="market-account-unified-tabs" role="tablist" aria-label={locale==='ID'?'Menu akun':'Account sections'}>
      {sections.map(([key,en,id,Icon])=><button key={key} type="button" role="tab" aria-selected={panel===key} className={panel===key?'is-active':''} onClick={()=>choose(key)}><Icon size={16}/><span>{locale==='ID'?id:en}</span>{key in activityCounts&&activityCounts[key as keyof ActivityCounts]>0&&<b className="market-activity-badge">{activityCounts[key as keyof ActivityCounts]>99?'99+':activityCounts[key as keyof ActivityCounts]}</b>}</button>)}
    </nav>
    <label className="market-account-mobile-select"><span>{locale==='ID'?'Bagian':'Section'}</span><select value={panel??'listings'} onChange={event=>choose(event.target.value as MarketAccountPanel)}>{sections.map(([key,en,id])=><option key={key} value={key}>{locale==='ID'?id:en}</option>)}</select></label>
    <div className={`market-account-unified-body is-${panel??'listings'}`} onClickCapture={event=>{if((event.target as HTMLElement).closest('a'))onOpenChange(false)}}>
      {panel==='listings'?<ListingsTab language={locale} timeZone={String(profile.timezone||'Asia/Jakarta')} onCreateListing={onCreateListing} onListingChanged={onRefresh}/>:panel==='offers'?<OffersTab key={initialConversationId??'offers'} language={locale} timeZone={String(profile.timezone||'Asia/Jakarta')} initialConversationId={initialConversationId??undefined}/>:panel==='orders'?<OrdersTab language={locale} initialOrderId={initialOrderId??undefined}/>:panel==='saved'?<SavedListings language={locale}/>:panel==='vault'?<VaultQuickActions account={account} locale={locale} onOpenChange={onOpenChange} onEdit={item=>{setEditingItem(item);onOpenChange(false);setEditorOpen(true)}}/>:panel==='wishlist'?<WishlistTab wishlist={account.wishlist} language={locale} onUpdated={async()=>{await onRefresh()}} onRemoveFromWishlist={async printingId=>{try{await api('/api/wishlist',{printingId,saved:false});toast.success(locale==='ID'?'Dihapus dari wishlist':'Removed from wishlist');await onRefresh()}catch(error){toast.error(error instanceof Error?error.message:(locale==='ID'?'Kartu gagal dihapus':'Could not remove card'))}}}/>:panel==='profile'?<ProfileQuickEdit key={`${profile.id}:${profile.updated_at??''}:${initialProfileTab}:${initialEditDeliveryAddress}`} profile={profile} locale={locale} initialTab={initialProfileTab} initialEditDeliveryAddress={initialEditDeliveryAddress} onSaved={onSaved}/>:null}
    </div>
  </DialogContent></Dialog>
  <AddEditItemModal open={editorOpen} onClose={()=>{setEditorOpen(false);setEditingItem(null)}} onSaved={async()=>{await onRefresh();setEditorOpen(false);setEditingItem(null)}} editingItem={editingItem} language={locale} gameSlug={(editingItem?.card as {gameSlug?:string}|undefined)?.gameSlug==='pokemon'||/^PK-/i.test(editingItem?.card?.code??'')?'pokemon':'one-piece'}/>
  </>;
}

function VaultQuickActions({account,locale,onOpenChange,onEdit}:{account:AccountState;locale:'EN'|'ID';onOpenChange:(open:boolean)=>void;onEdit:(item:EnrichedCollectionItem|null)=>void}){
  const cards=account.collection.slice(0,6).map(item=>({source:item,item:enrichCollectionItem(item,new Set())}));
  const total=account.collection.reduce((sum,item)=>sum+(item.type==='GRADED'?1:item.quantity),0);
  return <>
    <div className="market-vault-quick-summary"><div><strong>{total.toLocaleString(locale==='ID'?'id-ID':'en-US')}</strong><span>{locale==='ID'?'kartu':total===1?'card':'cards'}</span></div><div className="market-vault-summary-links"><Link href="/vault" onClick={()=>onOpenChange(false)}>{locale==='ID'?'Buka Vault':'Open Vault'}<ArrowRight size={15}/></Link><Link href="/vault?tab=portfolio" onClick={()=>onOpenChange(false)}>{locale==='ID'?'Portofolio':'Portfolio'}<ArrowRight size={15}/></Link></div></div>
    {cards.length?<div className="market-quick-vault-list">{cards.map(({source,item})=><div className="market-quick-vault-row" key={source.id}><Link href={vaultPublicCardHref(item)} className="market-quick-vault-art" onClick={()=>onOpenChange(false)} aria-label={`${locale==='ID'?'Lihat':'View'} ${item.card.name}`}><CardArt card={item.card}/></Link><Link href={vaultPublicCardHref(item)} className="market-quick-vault-copy" onClick={()=>onOpenChange(false)}><strong>{item.card.name}</strong><small>{vaultPublicCardReference(item)} | {item.language??item.card.language??'EN'} | ×{item.quantity}</small></Link><button type="button" className="market-quick-vault-edit" onClick={()=>onEdit(item)} aria-label={`${locale==='ID'?'Edit':'Edit'} ${item.card.name}`} title={locale==='ID'?'Edit kartu':'Edit card'}><Pencil size={16}/></button></div>)}</div>:<MarketActivityEmpty title={locale==='ID'?'Koleksi masih kosong':'Your Vault is empty'} description={locale==='ID'?'Tambahkan kartu untuk mulai mengelola koleksi.':'Add cards to start managing your collection.'} action={<button type="button" className="market-activity-empty-action" onClick={()=>onEdit(null)}><Plus size={14}/>{locale==='ID'?'Tambah kartu':'Add cards'}</button>}/>}
    <div className="market-quick-vault-actions">{cards.length>0&&<button type="button" className="button primary" onClick={()=>onEdit(null)}><Plus size={16}/>{locale==='ID'?'Tambah kartu':'Add card'}</button>}<Link className="market-quick-secondary" href="/decks" onClick={()=>onOpenChange(false)}>{locale==='ID'?`Deck (${account.decks.length})`:`Decks (${account.decks.length})`}<ArrowRight size={15}/></Link></div>
  </>;
}

type ProfileQuickTab='account'|'delivery'|'credits'|'membership'|'payouts'|'socials';
type MarketActivityProgress={points:number;level:string;pointsToNext:number;progressPercent:number;taskCounts:Record<MarketActivityAction,number>};
const marketActivityTasks=[
  {action:'vault_added',en:'Add a card to Vault',id:'Tambahkan kartu ke Vault'},
  {action:'listing_published',en:'Publish a listing',id:'Terbitkan listing'},
  {action:'offer_replied',en:'Reply to an offer',id:'Balas penawaran'},
  {action:'order_completed',en:'Complete an order',id:'Selesaikan pesanan'},
] as const;
type QuickPayoutSummary={earned:number;reserved:number;available:number;pendingSettlement:number;nextSettlementAt:string|null;minimumPayout:number;defaultBankAccountId:string|null;requests:Array<{id:string;amount:number;currency:string;status:string;createdAt:string}>};
type QuickProPaymentView={id:string;status:string;paymentMethod:string|null;paymentName:string|null;paymentNo:string|null;paymentInstructionsUrl:string|null;paymentQrImage:string|null;checkoutUrl:string|null;paymentFee:number|null;paymentTotal:number;amount:number;currency:string;paymentNeedsHelp:boolean;paymentExpiresAt?:string|null;expiresAt?:string|null};
const QUICK_COURIER_NAMES:Record<string,string>={jnt:'J&T Express',jne:'JNE Express',sicepat:'SiCepat',anteraja:'Anteraja',tiki:'TIKI',pos:'Pos Indonesia',lion:'Lion Parcel',ninja:'Ninja Xpress',wahana:'Wahana',grab:'GrabExpress',gojek:'GoSend'};
const QUICK_POPULAR_COURIERS=['jnt','jne','sicepat','grab','gojek'];
type QuickRegion={id:string;name:string;postalCode?:string|null;latitude?:number|null;longitude?:number|null};
const normalizeQuickRegion=(value:string)=>value.toLocaleLowerCase('id').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/^(provinsi|province|kota administrasi|kabupaten administrasi|kabupaten|kota|kab\.?|kec\.?|kecamatan)\s+/,'').replace(/[^a-z0-9]+/g,' ').trim();
async function loadQuickRegions(level:'provinces'|'regencies'|'districts'|'villages',parent?:string,context:{province?:string;city?:string;district?:string}={}):Promise<QuickRegion[]>{
  if(parent?.startsWith('local:')){
    const province=INDONESIAN_REGIONS.find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.province??''));
    const city=province&&getCities(province.name).find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.city??''));
    const district=province&&city&&getDistricts(province.name,city.name).find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.district??''));
    if(level==='provinces')return INDONESIAN_REGIONS.map(item=>({id:`local:province:${item.name}`,name:item.name}));
    if(level==='regencies'&&province)return getCities(province.name).map(item=>({id:`local:city:${province.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
    if(level==='districts'&&province&&city)return getDistricts(province.name,city.name).map(item=>({id:`local:district:${province.name}:${city.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
    if(level==='villages'&&province&&city&&district)return getSubdistricts(province.name,city.name,district.name).map(item=>({id:`local:village:${item.name}`,name:item.name,postalCode:item.postalCode,latitude:item.latitude,longitude:item.longitude}));
  }
  const params=new URLSearchParams({level});if(parent)params.set('parent',parent);
  try{const response=await fetch(`/api/shipping/regions?${params}`);const payload=await response.json() as {items?:QuickRegion[]};if(response.ok&&Array.isArray(payload.items)&&payload.items.length)return payload.items}catch{}
  const province=INDONESIAN_REGIONS.find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.province??''));
  const city=province&&getCities(province.name).find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.city??''));
  const district=province&&city&&getDistricts(province.name,city.name).find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(context.district??''));
  if(level==='provinces')return INDONESIAN_REGIONS.map(item=>({id:`local:province:${item.name}`,name:item.name}));
  if(level==='regencies'&&province)return getCities(province.name).map(item=>({id:`local:city:${province.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
  if(level==='districts'&&province&&city)return getDistricts(province.name,city.name).map(item=>({id:`local:district:${province.name}:${city.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
  if(level==='villages'&&province&&city&&district)return getSubdistricts(province.name,city.name,district.name).map(item=>({id:`local:village:${item.name}`,name:item.name,postalCode:item.postalCode,latitude:item.latitude,longitude:item.longitude}));
  return [];
}
function ProfileQuickEdit({profile,locale,onSaved,initialTab='account',initialEditDeliveryAddress=false}:{profile:Record<string,unknown>;locale:'EN'|'ID';onSaved:()=>Promise<void>|void;initialTab?:ProfileQuickTab;initialEditDeliveryAddress?:boolean}){
  const [displayName,setDisplayName]=useState(String(profile.display_name??''));
  const [phone,setPhone]=useState(String(profile.phone??''));
  const [preferredLocale,setPreferredLocale]=useState(String(profile.locale??'en'));
  const [currency,setCurrency]=useState(String(profile.currency??'IDR'));
  const [saving,setSaving]=useState(false);
  const [activityProgress,setActivityProgress]=useState<MarketActivityProgress|null>(null);
  const [tab,setTab]=useState<ProfileQuickTab>(initialTab);
  const [shipping,setShipping]=useState<Record<string,unknown>|null>(null);
  const [shippingLoadError,setShippingLoadError]=useState('');
  const [addressEditing,setAddressEditing]=useState(initialEditDeliveryAddress);
  const [addressSaving,setAddressSaving]=useState(false);
  const [addressDraft,setAddressDraft]=useState({recipientName:String(profile.display_name??''),phone:String(profile.phone??''),addressLine:'',province:'',city:'',district:'',subdistrict:'',postalCode:''});
  const [addressProvinces,setAddressProvinces]=useState<QuickRegion[]>([]);
  const [addressCities,setAddressCities]=useState<QuickRegion[]>([]);
  const [addressDistricts,setAddressDistricts]=useState<QuickRegion[]>([]);
  const [addressSubdistricts,setAddressSubdistricts]=useState<QuickRegion[]>([]);
  const [addressRegionLoading,setAddressRegionLoading]=useState({provinces:true,cities:false,districts:false,subdistricts:false});
  const [shippingLatitude,setShippingLatitude]=useState<number|null>(null);
  const [shippingLongitude,setShippingLongitude]=useState<number|null>(null);
  const [shippingMethods,setShippingMethods]=useState<string[]>(['jnt','jne']);
  const [proOrders,setProOrders]=useState<{id:string;status:string;amount:number;currency:string;createdAt:string;paidAt:string|null;billingPeriod:'monthly'|'yearly';paymentMethod:string|null;paymentChannel:string|null;paymentName:string|null;paymentCreated:boolean}[]>([]);
  const [proDetailsLoading,setProDetailsLoading]=useState(true);
  const [proPaymentView,setProPaymentView]=useState<QuickProPaymentView|null>(null);
  const [proPaymentViewLoading,setProPaymentViewLoading]=useState(false);
  const [proPaymentViewError,setProPaymentViewError]=useState('');
  const [proPaymentDismissed,setProPaymentDismissed]=useState(false);
  const [copiedProPaymentNo,setCopiedProPaymentNo]=useState(false);
  const [payoutAccounts,setPayoutAccounts]=useState<{id:string;bankName:string;bankCode?:string|null;payoutMethod?:'BANK_TRANSFER'|'EWALLET'|null;accountHolder:string;lastFour:string;verified?:boolean;isDefault:boolean}[]>([]);
  const [payoutChannels,setPayoutChannels]=useState<{method:'BANK_TRANSFER'|'EWALLET';channel:string;name:string}[]>([
    {method:'BANK_TRANSFER',channel:'CENAIDJA',name:'Bank BCA'},
    {method:'BANK_TRANSFER',channel:'BMRIIDJA',name:'Bank Mandiri'},
    {method:'BANK_TRANSFER',channel:'BRINIDJA',name:'Bank BRI'},
    {method:'BANK_TRANSFER',channel:'BNINIDJA',name:'Bank BNI'},
    {method:'BANK_TRANSFER',channel:'BSMDIDJA',name:'Bank Syariah Indonesia (BSI)'},
    {method:'BANK_TRANSFER',channel:'BNIAIDJA',name:'Bank CIMB Niaga'},
    {method:'BANK_TRANSFER',channel:'BBBAIDJA',name:'Bank Permata'},
    {method:'BANK_TRANSFER',channel:'BDINIDJA',name:'Bank Danamon'},
    {method:'BANK_TRANSFER',channel:'SSPIIDJA',name:'SeaBank Indonesia'},
    {method:'BANK_TRANSFER',channel:'ATOSIDJ1',name:'Bank Jago'},
    {method:'BANK_TRANSFER',channel:'BBLUIDJA',name:'Bank Digital BCA (Blu)'},
    {method:'BANK_TRANSFER',channel:'SUNIIDJA',name:'Bank BTPN / Jenius'},
    {method:'BANK_TRANSFER',channel:'FAMAIDJ1',name:'Superbank'},
    {method:'BANK_TRANSFER',channel:'HRDAIDJ1',name:'Allo Bank'},
    {method:'EWALLET',channel:'OVO',name:'OVO'},
    {method:'EWALLET',channel:'DANA',name:'DANA'},
    {method:'EWALLET',channel:'GOPAY',name:'GoPay'},
    {method:'EWALLET',channel:'SHOPEEPAY',name:'ShopeePay'},
    {method:'EWALLET',channel:'LINKAJA',name:'LinkAja'},
  ]);
  const [payoutChannelsLoaded,setPayoutChannelsLoaded]=useState(false);
  const [payoutInquiring,setPayoutInquiring]=useState(false);
  const [payoutSummary,setPayoutSummary]=useState<QuickPayoutSummary|null>(null);
  const [payoutEditing,setPayoutEditing]=useState(false);
  const [payoutSaving,setPayoutSaving]=useState(false);
  const [payoutRequesting,setPayoutRequesting]=useState(false);
  const [payoutAmount,setPayoutAmount]=useState('');
  const [payoutBankAccountId,setPayoutBankAccountId]=useState('');
  const [payoutDraft,setPayoutDraft]=useState<{id:string;bankName:string;bankCode:string;payoutMethod:'BANK_TRANSFER'|'EWALLET';accountHolder:string;accountNumber:string;verified:boolean;inquiryId:string;makeDefault:boolean}>({id:'',bankName:'',bankCode:'',payoutMethod:'BANK_TRANSFER',accountHolder:'',accountNumber:'',verified:false,inquiryId:'',makeDefault:true});
  const [proPlan,setProPlan]=useState<{amount:number|null;durationDays:number|null;annualAmount:number;annualDurationDays:number;maxActiveListings:number;freeMaxActiveListings:number;annualMaxActiveListings:number;freeDurationDays:number;freeListingLimits:{maxListingCopies:number;maxCopiesPerCard:number;maxCardTypes:number};monthlyListingLimits:{maxListingCopies:number;maxCopiesPerCard:number;maxCardTypes:number};annualListingLimits:{maxListingCopies:number;maxCopiesPerCard:number;maxCardTypes:number};freeProductStock:number;monthlyProductStock:number;annualProductStock:number;introOffer:boolean;introOfferEndsAt:string|null;introOfferLimit:number|null;introOfferSpotsRemaining:number|null;standardAmount:number|null;commissionPercent:number;freeCommissionPercent:number;buyerFeePercent:number;freeBuyerFeePercent:number;buyerFeeMinimum:number;sellerFeeMinimum:number;shippingVouchersPerMonth:number;shippingVouchersPerYear:number;shippingVoucherSharePercent:number;shippingVoucherCap:number;shippingVoucherMinSubtotal:number;freeSocialPostsPerWeek?:number;paymentChannels?:PaymentOption[];paymentChannelStatus?:'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready'}|null>(null);
  const [proPaymentLoading,setProPaymentLoading]=useState(true);
  const [proPayment,setProPayment]=useState<{method:PaymentMethod;channel:string}>({method:'qris',channel:'mpm'});
  const [proSubmitting,setProSubmitting]=useState(false);
  const [confirmingPro,setConfirmingPro]=useState(false);
  const [proBillingPeriod,setProBillingPeriod]=useState<'monthly'|'yearly'>('monthly');
  const isPro=String(profile.tier??'free').toLowerCase()==='pro';
  const [creditBalance,setCreditBalance]=useState(0);
  const [creditBalanceUsd,setCreditBalanceUsd]=useState(0);
  const [creditAutoRenew,setCreditAutoRenew]=useState(false);
  const [creditLedger,setCreditLedger]=useState<Array<{id:string;delta?:number;amount?:number;currency?:'IDR'|'USD';description:string;createdAt:string}>>([]);
  const [creditsLoading,setCreditsLoading]=useState(true);
  const [walletCurrency,setWalletCurrency]=useState<'IDR'|'USD'>('IDR');
  const [polarTopupLoading,setPolarTopupLoading]=useState<number|null>(null);
  const [proPayCurrency,setProPayCurrency]=useState<'IDR'|'USD'>('IDR');
  const [polarProLoading,setPolarProLoading]=useState(false);
  const [creditTopupAmount,setCreditTopupAmount]=useState<number|null>(null);
  const [customTopupInput,setCustomTopupInput]=useState('');
  const [pendingTopupAmount,setPendingTopupAmount]=useState<number|null>(null);
  const [promoCodeInput,setPromoCodeInput]=useState('');
  const [promoApplying,setPromoApplying]=useState(false);
  const [promoPreview,setPromoPreview]=useState<{eligible:boolean;code:string|null;title:string|null;rewardType?:'DISCOUNT'|'PRO_DAYS';rewardDays?:number;partnerName:string|null;bonusAmount:number;reason?:string}|null>(null);
  const [availablePromos,setAvailablePromos]=useState<{code:string;title:string;rewardType:'DISCOUNT'|'PRO_DAYS';rewardDays:number;bonusPercent:number;maxBonus:number;minAmount:number;firstTopupOnly:boolean;endsAt:string|null;eligible:boolean;bonusAmount:number;reason?:string}[]>([]);
  const [availablePromosLoading,setAvailablePromosLoading]=useState(false);
  const [promoModalOpen,setPromoModalOpen]=useState(false);
  const [creditPaymentView,setCreditPaymentView]=useState<QuickProPaymentView|null>(null);
  const [creditPaymentError,setCreditPaymentError]=useState('');
  const [pendingCreditOrders,setPendingCreditOrders]=useState<Array<{id:string;amount:number;currency:string;status:string;paymentCreated:boolean;paymentMethod:string|null;paymentChannel:string|null;paymentName:string|null;createdAt:string;expiresAt:string|null}>>([]);
  const [resumingCreditOrderId,setResumingCreditOrderId]=useState<string|null>(null);
  const [copiedCreditPaymentNo,setCopiedCreditPaymentNo]=useState(false);
  const [creditAutoRenewSaving,setCreditAutoRenewSaving]=useState(false);
  const [creditProPaying,setCreditProPaying]=useState(false);
  const [proApplyCredits,setProApplyCredits]=useState(false);
  const t=(en:string,id:string)=>locale==='ID'?id:en;
  const pendingProOrder=proOrders.find(order=>order.status==='PENDING_PAYMENT')??null;
  const selectedProPeriod=pendingProOrder?.billingPeriod??(isPro?'yearly':proBillingPeriod);
  const selectedProAmount=pendingProOrder?.amount??(selectedProPeriod==='yearly'?(proPlan?.annualAmount??298800):(proPlan?.amount??29900));
  const selectedProDays=selectedProPeriod==='yearly'?(proPlan?.annualDurationDays??365):(proPlan?.durationDays??30);
  const selectedProPrice=new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(selectedProAmount);
  const proPaymentOptions=proPlan?.paymentChannels?.length?proPlan.paymentChannels:defaultPaymentOptions;
  const proSelectedOption=proPaymentOptions.find(option=>option.method===proPayment.method&&option.channel===proPayment.channel&&option.available!==false)??preferredPaymentOption(proPaymentOptions);
  const proPaymentFee=estimatePaymentFee(proSelectedOption,selectedProAmount);
  const proStandardPrice=new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(proPlan?.standardAmount??29900);
  const proAnnualAmount=proPlan?.annualAmount??298800;
  const proMonthlyStandardAmount=proPlan?.standardAmount??proPlan?.amount??29900;
  const proAnnualSavings=Math.max(0,proMonthlyStandardAmount*12-proAnnualAmount);
  const proAnnualSavingsPercent=proMonthlyStandardAmount>0?Math.round(proAnnualSavings/(proMonthlyStandardAmount*12)*100):0;
  const proAnnualSavingsLabel=new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(proAnnualSavings);
  const proIntroTerms=proPlan?.introOffer?t(`Intro price for ${proPlan.durationDays??30} days. Then ${proStandardPrice} per 30 days. Renew manually.`,`Harga perkenalan berlaku ${proPlan.durationDays??30} hari. Setelah itu ${proStandardPrice} per 30 hari. Perpanjangan dilakukan manual.`):'';
  const fetchShippingOrigin=useCallback(async()=>{
    const response=await fetch('/api/shipping/origin',{cache:'no-store',credentials:'same-origin'});
    const value=await response.json() as {origin:Record<string,unknown>|null;error?:string};
    if(!response.ok)throw new Error(value.error||'Could not load the delivery address.');
    if(value.origin&&String(value.origin.ownerId??'')!==String(profile.id??''))throw new Error('We could not verify this delivery address. Reload before editing it.');
    return value.origin;
  },[profile.id]);
  const applyShippingOrigin=useCallback((origin:Record<string,unknown>|null)=>{
    setShipping(origin);
    if(origin){const regions=origin.regionNames&&typeof origin.regionNames==='object'?origin.regionNames as Record<string,string>:{};setAddressDraft({recipientName:String(origin.recipientName??''),phone:String(origin.phone??''),addressLine:String(origin.addressLine??''),province:String(regions.province??''),city:String(regions.city??origin.city??''),district:String(regions.district??''),subdistrict:String(regions.subdistrict??''),postalCode:String(origin.postalCode??'')});setShippingLatitude(typeof origin.latitude==='number'?origin.latitude:null);setShippingLongitude(typeof origin.longitude==='number'?origin.longitude:null);const couriers=enabledShippingCouriers(Array.isArray(origin.shippingMethods)?origin.shippingMethods:[]);setShippingMethods(couriers.length?couriers:['jnt','jne'])}
    else{setAddressDraft({recipientName:String(profile.display_name??''),phone:String(profile.phone??''),addressLine:'',province:'',city:'',district:'',subdistrict:'',postalCode:''});setShippingLatitude(null);setShippingLongitude(null)}
  },[profile.display_name,profile.phone]);
  const loadShipping=async()=>{try{const origin=await fetchShippingOrigin();applyShippingOrigin(origin);setShippingLoadError('');return true}catch(error){setShipping(null);setShippingLoadError(error instanceof Error?error.message:'Could not load the delivery address.');return false}};
  const loadPayoutAccounts=async()=>{try{const [value,summary]=await Promise.all([api<{accounts:typeof payoutAccounts}>('/api/profile/bank-accounts'),api<QuickPayoutSummary>('/api/profile/payouts')]);const accounts=value.accounts??[];setPayoutAccounts(accounts);setPayoutSummary(summary);setPayoutBankAccountId(current=>accounts.some(account=>account.id===current)?current:summary.defaultBankAccountId??accounts.find(account=>account.isDefault)?.id??accounts[0]?.id??'');setPayoutAmount(String(summary.available))}catch{setPayoutAccounts([]);setPayoutSummary(null)}};
  const loadCredits=useCallback(async()=>{setCreditsLoading(true);try{const data=await api<{balance:number;balanceUsd?:number;autoRenewPro:boolean;ledger:Array<{id:string;delta?:number;amount?:number;currency?:'IDR'|'USD';description:string;createdAt:string}>;pendingOrders?:typeof pendingCreditOrders}>('/api/market/credits');setCreditBalance(Number(data.balance??0));setCreditBalanceUsd(Number(data.balanceUsd??0));setCreditAutoRenew(Boolean(data.autoRenewPro));setCreditLedger(Array.isArray(data.ledger)?data.ledger:[]);setPendingCreditOrders(Array.isArray(data.pendingOrders)?data.pendingOrders:[])}catch{setCreditLedger([]);setPendingCreditOrders([])}finally{setCreditsLoading(false)}},[]);
  useEffect(()=>{void loadCredits()},[loadCredits,profile.id]);
  useEffect(()=>{
    let active=true;
    setProDetailsLoading(true);
    Promise.all([
      fetchShippingOrigin().then(origin=>({origin,error:''})).catch(error=>({origin:null,error:error instanceof Error?error.message:'Could not load the delivery address.'})),
      fetch('/api/checkout/pro/orders',{cache:'no-store'}).then(response=>response.ok?response.json() as Promise<{orders?:typeof proOrders}>:{orders:[]}).catch(()=>({orders:[]})),
      api<{accounts:typeof payoutAccounts}>('/api/profile/bank-accounts').catch(()=>({accounts:[]})),
      api<QuickPayoutSummary>('/api/profile/payouts').catch(()=>null),
      api<typeof proPlan>('/api/checkout/pro').catch(()=>null),
    ]).then(([shippingResult,ordersResult,payoutResult,payoutSummaryResult,planResult])=>{
      if(!active)return;
      applyShippingOrigin(shippingResult.origin);
      setShippingLoadError(shippingResult.error);
      setProOrders(Array.isArray(ordersResult.orders)?ordersResult.orders:[]);
      setPayoutAccounts(payoutResult.accounts??[]);
      setPayoutSummary(payoutSummaryResult);
      setPayoutBankAccountId(payoutSummaryResult?.defaultBankAccountId??payoutResult.accounts?.find(account=>account.isDefault)?.id??payoutResult.accounts?.[0]?.id??'');
      setPayoutAmount(payoutSummaryResult?String(payoutSummaryResult.available):'');
      setProPlan(planResult);
      setProPaymentLoading(false);
      const options=planResult?.paymentChannels?.length?planResult.paymentChannels:defaultPaymentOptions;const preferred=preferredPaymentOption(options);if(preferred)setProPayment({method:preferred.method,channel:preferred.channel});
    }).finally(()=>{if(active)setProDetailsLoading(false)});
    return()=>{active=false};
  },[profile.id,profile.display_name,profile.phone,fetchShippingOrigin,applyShippingOrigin]);
  useEffect(()=>{
    if(!confirmingPro&&!pendingTopupAmount)return;
    let active=true;
    setProPaymentLoading(true);
    api<typeof proPlan>('/api/checkout/pro').then(result=>{
      if(!active||!result)return;
      setProPlan(result);
      const options=result.paymentChannels?.length?result.paymentChannels:defaultPaymentOptions;
      const preferred=preferredPaymentOption(options);
      if(preferred)setProPayment(current=>options.some(option=>option.method===current.method&&option.channel===current.channel&&option.available!==false)?current:{method:preferred.method,channel:preferred.channel});
    }).catch(()=>{if(active)setProPlan(current=>current?{...current,paymentChannels:[],paymentChannelStatus:'provider_unavailable'}:current)}).finally(()=>{if(active)setProPaymentLoading(false)});
    return()=>{active=false};
  },[confirmingPro,pendingTopupAmount]);
  useEffect(()=>{let active=true;api<MarketActivityProgress>('/api/market/progress').then(value=>{if(active)setActivityProgress(value)}).catch(()=>{if(active)setActivityProgress(null)});return()=>{active=false}},[profile.id]);
  useEffect(()=>{let active=true;setAddressRegionLoading(current=>({...current,provinces:true}));void loadQuickRegions('provinces').then(items=>{if(active)setAddressProvinces(items)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,provinces:false}))});return()=>{active=false}},[]);
  useEffect(()=>{if(!addressDraft.province){setAddressCities([]);setAddressRegionLoading(current=>({...current,cities:false}));return}let active=true;setAddressRegionLoading(current=>({...current,cities:true}));const parent=addressProvinces.find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.province));void loadQuickRegions('regencies',parent?.id,{province:addressDraft.province}).then(items=>{if(active)setAddressCities(items)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,cities:false}))});return()=>{active=false}},[addressDraft.province,addressProvinces]);
  useEffect(()=>{if(!addressDraft.city){setAddressDistricts([]);setAddressRegionLoading(current=>({...current,districts:false}));return}let active=true;setAddressRegionLoading(current=>({...current,districts:true}));const parent=addressCities.find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.city));void loadQuickRegions('districts',parent?.id,{province:addressDraft.province,city:addressDraft.city}).then(items=>{if(active)setAddressDistricts(items)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,districts:false}))});return()=>{active=false}},[addressDraft.province,addressDraft.city,addressCities]);
  useEffect(()=>{if(!addressDraft.district){setAddressSubdistricts([]);setAddressRegionLoading(current=>({...current,subdistricts:false}));return}let active=true;setAddressRegionLoading(current=>({...current,subdistricts:true}));const parent=addressDistricts.find(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.district));void loadQuickRegions('villages',parent?.id,{province:addressDraft.province,city:addressDraft.city,district:addressDraft.district}).then(items=>{if(active)setAddressSubdistricts(items)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,subdistricts:false}))});return()=>{active=false}},[addressDraft.province,addressDraft.city,addressDraft.district,addressDistricts]);
  const pendingProCount=proOrders.filter(order=>order.status==='PENDING_PAYMENT').length;
  const payoutRequestPending=payoutSummary?.requests.some(request=>request.status==='REQUESTED'||request.status==='PROCESSING')??false;
  const latestPaidProOrder=proOrders.filter(order=>order.paidAt).sort((a,b)=>Date.parse(b.paidAt??'')-Date.parse(a.paidAt??''))[0];
  const proDate=(value:string)=>formatDateTimeWithOffset(value,locale==='ID'?'id':'en',String(profile.timezone||'Asia/Jakarta'));
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setSaving(true);
    try{await api('/api/profile',{username:String(profile.username??''),displayName,phone,region:String(profile.region??'ID'),currency,timezone:String(profile.timezone??'Asia/Jakarta'),locale:preferredLocale});await onSaved();toast.success(locale==='ID'?'Profil diperbarui':'Profile updated')}
    catch(error){toast.error(error instanceof Error?error.message:(locale==='ID'?'Profil tidak dapat disimpan':'Could not save profile'))}
    finally{setSaving(false)}
  };
  const saveAddress=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(shippingMethods.some(method=>method==='grab'||method==='gojek')&&(shippingLatitude===null||shippingLongitude===null)){toast.error(t('Pin your pickup point to use instant couriers.','Tandai titik penjemputan untuk memakai kurir instan.'));return}setAddressSaving(true);const sameLocation=shipping?.postalCode===addressDraft.postalCode&&shipping?.city===addressDraft.city;try{await api('/api/shipping/origin',{...addressDraft,areaId:sameLocation?shipping?.areaId:null,latitude:shippingLatitude,longitude:shippingLongitude,shippingMethods,regions:{province:addressDraft.province,city:addressDraft.city,district:addressDraft.district,subdistrict:addressDraft.subdistrict}},'POST');if(!await loadShipping())throw new Error('The address was submitted but could not be reloaded. Please reload before leaving this page.');setAddressEditing(false);if(typeof window!=='undefined'){window.localStorage.setItem('vivreplay-seller-city',addressDraft.city);window.dispatchEvent(new CustomEvent('vivreplay:shipping-updated',{detail:{city:addressDraft.city}}));}toast.success(t('Delivery settings saved','Pengaturan pengiriman disimpan'))}catch(error){toast.error(error instanceof Error?error.message:t('Could not save delivery settings','Pengaturan pengiriman tidak dapat disimpan'))}finally{setAddressSaving(false)}};
  useEffect(()=>{
    if(tab!=='payouts'&&!payoutEditing)return;
    if(payoutChannelsLoaded)return;
    let active=true;
    setPayoutChannelsLoaded(true);
    api<{channels?:typeof payoutChannels}>('/api/profile/bank-accounts/channels').then(res=>{if(active&&Array.isArray(res.channels)&&res.channels.length>0)setPayoutChannels(res.channels)}).catch(()=>undefined);
    return()=>{active=false};
  },[tab,payoutEditing,payoutChannelsLoaded]);
  const verifyPayoutAccount=async()=>{
    if(!payoutDraft.bankCode||!payoutDraft.accountNumber){toast.error(t('Select a bank and enter the account number first.','Pilih bank dan masukkan nomor rekening terlebih dahulu.'));return}
    setPayoutInquiring(true);
    try{
      const res=await api<{id?:string|null;accountHolderName:string;verified:boolean}>('/api/profile/bank-accounts/inquiry',{payoutMethod:payoutDraft.payoutMethod,bankCode:payoutDraft.bankCode,accountNumber:payoutDraft.accountNumber},'POST');
      setPayoutDraft(current=>({...current,accountHolder:res.accountHolderName,verified:true,inquiryId:res.id??''}));
      toast.success(t(`Verified: ${res.accountHolderName}`,`Terverifikasi: ${res.accountHolderName}`));
    }catch(error){
      setPayoutDraft(current=>({...current,verified:false,inquiryId:''}));
      toast.error(error instanceof Error?error.message:t('Could not verify this account','Rekening tidak dapat diverifikasi'));
    }finally{setPayoutInquiring(false)}
  };
  const savePayout=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();setPayoutSaving(true);const hasRealCode=Boolean(payoutDraft.bankCode&&payoutDraft.bankCode!=='OTHER');try{await api('/api/profile/bank-accounts',{...(payoutDraft.id?{id:payoutDraft.id}:{}),bankName:payoutDraft.bankName,...(hasRealCode?{bankCode:payoutDraft.bankCode,payoutMethod:payoutDraft.payoutMethod}:{}),accountHolder:payoutDraft.accountHolder,...(payoutDraft.accountNumber?{accountNumber:payoutDraft.accountNumber}:{}),verified:payoutDraft.verified,...(payoutDraft.inquiryId?{inquiryId:payoutDraft.inquiryId}:{}),makeDefault:payoutDraft.makeDefault},'POST');await loadPayoutAccounts();setPayoutEditing(false);setPayoutDraft({id:'',bankName:'',bankCode:'',payoutMethod:'BANK_TRANSFER',accountHolder:'',accountNumber:'',verified:false,inquiryId:'',makeDefault:true});toast.success(t('Payout account saved','Rekening pencairan disimpan'))}catch(error){toast.error(error instanceof Error?error.message:t('Could not save payout account','Rekening tidak dapat disimpan'))}finally{setPayoutSaving(false)}};
  const requestPayout=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(!payoutBankAccountId)return;setPayoutRequesting(true);try{const res=await api<{autoDispatched?:boolean;status?:string}>('/api/profile/payouts',{bankAccountId:payoutBankAccountId,amount:Number(payoutAmount)},'POST');toast.success(res.autoDispatched?(res.status==='PAID'?t('Payout sent to your account!','Pencairan dikirim ke rekening Anda!'):t('Withdrawal sent and processing!','Pencairan dikirim dan sedang diproses!')):t('Withdrawal requested','Pencairan diminta'));await loadPayoutAccounts()}catch(error){toast.error(error instanceof Error?error.message:t('Could not request withdrawal','Pencairan tidak dapat diminta'))}finally{setPayoutRequesting(false)}};
  const beginProCheckout=async(targetOrder=pendingProOrder)=>{if(!targetOrder&&!phone.trim()){setTab('account');toast.error(t('Add your phone number in Account to continue.','Tambahkan nomor telepon di bagian Akun untuk melanjutkan.'));return}setConfirmingPro(true);setProSubmitting(true);setProPaymentViewLoading(true);setProPaymentViewError('');try{let orderId=targetOrder?.id;if(!orderId){const result=await api<{id:string;paidWithCredits?:boolean}>('/api/checkout/pro',{billingPeriod:selectedProPeriod,introOffer:selectedProPeriod==='monthly'&&Boolean(proPlan?.introOffer),applyCredits:proApplyCredits&&creditBalance>0,paymentMethod:proPayment.method,paymentChannel:proPayment.channel});if(result.paidWithCredits){await Promise.all([onSaved(),loadCredits()]);setConfirmingPro(false);toast.success(t('Market Pro activated with VivrePlay Credits!','Market Pro diaktifkan dengan Kredit VivrePlay!'));return}orderId=result.id}if(!targetOrder?.paymentCreated){const response=await fetch(`/api/checkout/order/${encodeURIComponent(orderId)}/instrument`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({paymentMethod:proPayment.method,paymentChannel:proPayment.channel})});const instrument=await response.json() as {error?:string};if(!response.ok)throw new Error(instrument.error??t('Payment could not be started.','Pembayaran tidak dapat dimulai.'))}const response=await fetch(`/api/checkout/order/${encodeURIComponent(orderId)}`,{cache:'no-store',headers:{'Cache-Control':'no-cache'}});const order=await response.json() as QuickProPaymentView&{error?:string};if(!response.ok)throw new Error(order.error??t('Payment details could not be loaded.','Detail pembayaran tidak dapat dimuat.'));setProPaymentView(order);setConfirmingPro(true)}catch(error){const message=error instanceof Error?error.message:t('Could not start checkout','Checkout tidak dapat dimulai');setProPaymentViewError(message);toast.error(message)}finally{setProSubmitting(false);setProPaymentViewLoading(false)}};
  const toggleAutoRenewPro=async(next:boolean)=>{setCreditAutoRenewSaving(true);try{const res=await api<{autoRenewPro:boolean}>('/api/market/credits',{autoRenewPro:next},'PATCH');setCreditAutoRenew(Boolean(res.autoRenewPro));toast.success(res.autoRenewPro?t('Auto-renew with Credits enabled','Perpanjangan otomatis dengan Kredit aktif'):t('Auto-renew with Credits turned off','Perpanjangan otomatis dengan Kredit dimatikan'))}catch(error){toast.error(error instanceof Error?error.message:t('Could not update auto-renew','Tidak dapat memperbarui perpanjangan otomatis'))}finally{setCreditAutoRenewSaving(false)}};
  const checkTopupPromo=useCallback(async(amount:number,code?:string)=>{
    setPromoApplying(true);
    try{
      const params=new URLSearchParams({amount:String(amount)});
      if(code?.trim())params.set('code',code.trim());
      const res=await api<NonNullable<typeof promoPreview>>(`/api/market/credits/promo?${params}`);
      setPromoPreview(res);
      if(code?.trim()&&!res.eligible&&res.reason)toast.error(res.reason);
    }catch{
      setPromoPreview(null);
    }finally{
      setPromoApplying(false);
    }
  },[]);
  const loadAvailablePromos=useCallback(async(amount?:number)=>{
    setAvailablePromosLoading(true);
    try{
      const params=new URLSearchParams({list:'1'});
      if(amount&&amount>0)params.set('amount',String(amount));
      const res=await api<{promos?:typeof availablePromos}>(`/api/market/credits/promo?${params}`);
      setAvailablePromos(Array.isArray(res.promos)?res.promos:[]);
    }catch{
      setAvailablePromos([]);
    }finally{
      setAvailablePromosLoading(false);
    }
  },[]);
  useEffect(()=>{
    if(tab==='credits')void loadAvailablePromos(pendingTopupAmount??undefined);
  },[tab,pendingTopupAmount,loadAvailablePromos]);
  useEffect(()=>{
    if(!pendingTopupAmount){setPromoPreview(null);return}
    void checkTopupPromo(pendingTopupAmount,promoCodeInput||undefined);
  },[pendingTopupAmount,checkTopupPromo]);
  const startCreditTopup=async(amount:number)=>{if(!phone.trim()){setTab('account');toast.error(t('Add your phone number in Account to continue.','Tambahkan nomor telepon di bagian Akun untuk melanjutkan.'));return}setCreditTopupAmount(amount);setCreditPaymentError('');try{const res=await api<{id:string}>('/api/market/credits',{amount,paymentMethod:proPayment.method,paymentChannel:proPayment.channel,...(promoPreview?.eligible&&promoPreview.code?{promoCode:promoPreview.code}:{})},'POST');const instRes=await fetch(`/api/checkout/order/${encodeURIComponent(res.id)}/instrument`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({paymentMethod:proPayment.method,paymentChannel:proPayment.channel})});const instJson=await instRes.json() as {error?:string};if(!instRes.ok)throw new Error(instJson.error??t('Payment could not be started.','Pembayaran tidak dapat dimulai.'));const orderRes=await fetch(`/api/checkout/order/${encodeURIComponent(res.id)}`,{cache:'no-store',headers:{'Cache-Control':'no-cache'}});const order=await orderRes.json() as QuickProPaymentView&{error?:string};if(!orderRes.ok)throw new Error(order.error??t('Payment details could not be loaded.','Detail pembayaran tidak dapat dimuat.'));setCreditPaymentView(order);setPendingTopupAmount(null);setPromoCodeInput('');setPromoPreview(null);void loadCredits()}catch(error){const message=error instanceof Error?error.message:t('Could not start credit top-up','Tidak dapat memulai isi ulang kredit');setCreditPaymentError(message);toast.error(message)}finally{setCreditTopupAmount(null)}};
  const resumePendingCreditOrder=async(pendingOrder:(typeof pendingCreditOrders)[number])=>{setResumingCreditOrderId(pendingOrder.id);setCreditPaymentError('');try{if(!pendingOrder.paymentCreated){const instRes=await fetch(`/api/checkout/order/${encodeURIComponent(pendingOrder.id)}/instrument`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({paymentMethod:pendingOrder.paymentMethod??proPayment.method,paymentChannel:pendingOrder.paymentChannel??proPayment.channel})});const instJson=await instRes.json() as {error?:string};if(!instRes.ok)throw new Error(instJson.error??t('Payment could not be started.','Pembayaran tidak dapat dimulai.'))}const orderRes=await fetch(`/api/checkout/order/${encodeURIComponent(pendingOrder.id)}`,{cache:'no-store',headers:{'Cache-Control':'no-cache'}});const order=await orderRes.json() as QuickProPaymentView&{error?:string};if(!orderRes.ok)throw new Error(order.error??t('Payment details could not be loaded.','Detail pembayaran tidak dapat dimuat.'));setCreditPaymentView(order);setPendingTopupAmount(null);void loadCredits()}catch(error){toast.error(error instanceof Error?error.message:t('Could not load payment details','Detail pembayaran tidak dapat dimuat'))}finally{setResumingCreditOrderId(null)}};
  const cancelPendingCreditOrder=async(orderId:string)=>{setResumingCreditOrderId(orderId);try{const res=await fetch(`/api/market/credits?orderId=${encodeURIComponent(orderId)}`,{method:'DELETE'});if(!res.ok)throw new Error(t('Could not cancel pending top-up','Tidak dapat membatalkan isi ulang tertunda'));await loadCredits();toast.success(t('Pending top-up cancelled','Isi ulang tertunda dibatalkan'))}catch(error){toast.error(error instanceof Error?error.message:t('Could not cancel pending top-up','Tidak dapat membatalkan isi ulang tertunda'))}finally{setResumingCreditOrderId(null)}};
  const payProWithCredits=async()=>{setCreditProPaying(true);try{await api<{paid?:boolean}>('/api/checkout/pro',{billingPeriod:selectedProPeriod,introOffer:selectedProPeriod==='monthly'&&Boolean(proPlan?.introOffer),payWithCredits:true},'POST');await Promise.all([onSaved(),loadCredits()]);setConfirmingPro(false);toast.success(t('Market Pro activated with VivrePlay Credits!','Market Pro diaktifkan dengan Kredit VivrePlay!'))}catch(error){toast.error(error instanceof Error?error.message:t('Could not pay with Credits','Tidak dapat membayar dengan Kredit'))}finally{setCreditProPaying(false)}};
  const startUsdCreditTopup=async(amountCents:number)=>{setPolarTopupLoading(amountCents);setCreditPaymentError('');try{const res=await api<{checkoutUrl?:string}>('/api/checkout/polar',{kind:'CREDITS',amountCents,paymentMethod:'polar'},'POST');if(res.checkoutUrl){window.open(res.checkoutUrl,'_blank','noopener,noreferrer');toast.success(t('Opened USD checkout in a new tab.','Checkout USD dibuka di tab baru.'))}}catch(error){const msg=error instanceof Error?error.message:t('Could not start USD checkout','Tidak dapat memulai checkout USD');setCreditPaymentError(msg);toast.error(msg)}finally{setPolarTopupLoading(null)}};
  const startUsdProCheckout=async(paymentMethod:'polar'|'credits')=>{setPolarProLoading(true);try{const res=await api<{checkoutUrl?:string;paidWithCredits?:boolean}>('/api/checkout/polar',{kind:'PRO',proBillingCycle:selectedProPeriod==='yearly'?'annual':'monthly',paymentMethod},'POST');if(res.paidWithCredits){await Promise.all([onSaved(),loadCredits()]);toast.success(t('Market Pro activated with USD Credits!','Market Pro diaktifkan dengan Kredit USD!'));return}if(res.checkoutUrl){window.open(res.checkoutUrl,'_blank','noopener,noreferrer');toast.success(t('Opened USD checkout in a new tab.','Checkout USD dibuka di tab baru.'))}}catch(error){toast.error(error instanceof Error?error.message:t('Could not start USD Pro checkout','Tidak dapat memulai checkout Pro USD'))}finally{setPolarProLoading(false)}};
  useEffect(()=>{
    if(!pendingProOrder?.paymentCreated){setProPaymentView(null);setProPaymentViewLoading(false);setProPaymentViewError('');return}
    let active=true;
    setConfirmingPro(true);
    setProPaymentDismissed(false);
    setProPaymentView(null);
    setProPaymentViewError('');
    setProPaymentViewLoading(true);
    fetch(`/api/checkout/order/${encodeURIComponent(pendingProOrder.id)}`,{cache:'no-store',headers:{'Cache-Control':'no-cache'}})
      .then(async response=>{
        const order=await response.json() as QuickProPaymentView&{error?:string};
        if(!response.ok)throw new Error(order.error??t('Payment details could not be loaded.','Detail pembayaran tidak dapat dimuat.'));
        if(active)setProPaymentView(order);
      })
      .catch(error=>{if(active)setProPaymentViewError(error instanceof Error?error.message:t('Payment details could not be loaded.','Detail pembayaran tidak dapat dimuat.'))})
      .finally(()=>{if(active)setProPaymentViewLoading(false)});
    return()=>{active=false};
  },[pendingProOrder?.id,pendingProOrder?.paymentCreated]);
  return <div className="market-profile-quick">
    <nav className="market-profile-quick-tabs" role="tablist" aria-label={t('Profile sections','Bagian profil')}>
      {(['account','delivery','credits','membership','payouts','socials'] as const).map(key=><button type="button" role="tab" aria-selected={tab===key} key={key} className={tab===key?'is-active':''} onClick={()=>setTab(key)}>
        {key==='account'?<User size={15}/>:key==='delivery'?<Truck size={15}/>:key==='credits'?<Coins size={15}/>:key==='membership'?<Crown size={15}/>:key==='payouts'?<Wallet size={15}/>:<Megaphone size={15}/>}
        <span>{key==='account'?t('Account','Akun'):key==='delivery'?t('Delivery','Pengiriman'):key==='credits'?t('Credits','Kredit'):key==='membership'?'Market Pro':key==='payouts'?t('Payouts','Pencairan'):t('Socials','Sosial')}</span>
        {key==='membership'&&pendingProCount>0&&<b className="market-activity-badge">{pendingProCount>99?'99+':pendingProCount}</b>}
      </button>)}
    </nav>
    {tab==='account'&&<form className="market-quick-profile-form" onSubmit={submit}>
      <label>{t('Display name','Nama tampilan')}<input required minLength={2} maxLength={50} value={displayName} onChange={event=>setDisplayName(event.target.value)}/></label>
      <PhoneInput label={t('Phone number','Nomor telepon')} value={phone} onChange={setPhone} locale={locale}/>
      <label>{t('Language','Bahasa')}<Select value={preferredLocale} onValueChange={setPreferredLocale}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="en">English</SelectItem><SelectItem value="id">Bahasa Indonesia</SelectItem></SelectContent></Select></label>
      <label>{t('Currency','Mata uang')}<Select value={currency} onValueChange={setCurrency}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="IDR">IDR</SelectItem><SelectItem value="USD">USD</SelectItem><SelectItem value="JPY">JPY</SelectItem></SelectContent></Select></label>
      <button className="button primary" type="submit" disabled={saving}><User size={16}/>{saving?t('Saving…','Menyimpan…'):t('Save changes','Simpan perubahan')}</button>
    </form>}
    {tab==='account'&&activityProgress&&<section className="market-activity-progress-card" aria-label={t('Market progress','Progres Market')}>
      <div className="market-activity-progress-copy"><span>{t('MARKET ACTIVITY','AKTIVITAS MARKET')}</span><strong>{activityProgress.level}</strong><small>{t('Earn points by using Vault and Market.','Dapatkan poin dengan memakai Vault dan Market.')}</small></div>
      <div className="market-activity-progress-score"><b>{activityProgress.points}</b><span>{t('points','poin')}</span></div>
      <div className="market-activity-progress-track" role="progressbar" aria-label={t('Progress to next level','Progres ke level berikutnya')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={activityProgress.progressPercent}><i style={{width:`${activityProgress.progressPercent}%`}}/></div>
      <small className="market-activity-progress-next">{activityProgress.pointsToNext>0?t(`${activityProgress.pointsToNext} points to the next level`,`${activityProgress.pointsToNext} poin lagi ke level berikutnya`):t('Highest level reached','Level tertinggi tercapai')}</small>
      <details className="market-activity-tasks">
        <summary>{t('See all point-earning tasks','Lihat semua aktivitas penghasil poin')}</summary>
        <div className="market-activity-task-list">
          <small className="market-activity-task-period">{t('Counts use a rolling 30-day period.','Perhitungan memakai periode bergulir 30 hari.')}</small>
          <ul>{marketActivityTasks.map(task=>{
            const reward=MARKET_ACTIVITY_REWARDS[task.action];
            const count=Math.min(reward.monthlyLimit,activityProgress.taskCounts?.[task.action]??0);
            return <li key={task.action}>
              <span className="market-activity-task-copy"><strong>{locale==='ID'?task.id:task.en}</strong><small>{t(`+${reward.points} point per action`,`+${reward.points} poin per aktivitas`)}</small></span>
              <span className="market-activity-task-count"><b>{count} / {reward.monthlyLimit}</b><small>{t('this period','periode ini')}</small></span>
            </li>;
          })}</ul>
        </div>
      </details>
    </section>}
    {tab==='delivery'&&<section className="market-profile-quick-section">
      <div className="market-profile-quick-card">
        <span className="market-profile-quick-card-icon"><MapPin size={18}/></span>
        <div><strong>{shipping?t('Default delivery address','Alamat pengiriman utama'):shippingLoadError?t('Address could not be verified','Alamat tidak dapat diverifikasi'):t('No delivery address saved','Belum ada alamat pengiriman')}</strong>
          {shippingLoadError&&<p role="alert">{shippingLoadError}</p>}
          {shipping?<><p>{String(shipping.recipientName??'')}{shipping.phone?` | ${String(shipping.phone)}`:''}</p><p>{formatDeliveryAddress([shipping.addressLine,...(shipping.regionNames&&typeof shipping.regionNames==='object'?Object.values(shipping.regionNames as Record<string,string>):[]),shipping.city,shipping.postalCode])}</p></>:<p>{t('Add an address to get delivery rates at checkout.','Tambahkan alamat untuk melihat ongkir saat checkout.')}</p>}
          {shipping&&<div className="market-profile-courier-summary"><span>{t('Couriers','Kurir')}</span><strong>{shippingMethods.map(method=>QUICK_COURIER_NAMES[method]).filter(Boolean).join(', ')||t('None selected','Belum dipilih')}</strong></div>}
        </div>
        {shippingLoadError?<button type="button" className="market-profile-quick-edit-link" onClick={()=>void loadShipping()}>{t('Reload address','Muat ulang alamat')}</button>:<button type="button" className="market-profile-quick-edit-link" onClick={()=>setAddressEditing(value=>!value)}><Pencil size={15}/>{t(shipping?'Edit address':'Add address',shipping?'Ubah alamat':'Tambah alamat')}</button>}
      </div>
      {addressEditing&&!shippingLoadError&&<form className="market-quick-profile-form market-quick-address-form" onSubmit={event=>void saveAddress(event)}>
        <label>{t('Recipient','Penerima')}<input autoFocus={initialEditDeliveryAddress} required minLength={2} maxLength={100} autoComplete="name" value={addressDraft.recipientName} onChange={event=>setAddressDraft({...addressDraft,recipientName:event.target.value})}/></label>
        <PhoneInput required label={t('Phone number','Nomor telepon')} autoComplete="tel" value={addressDraft.phone} onChange={value=>setAddressDraft({...addressDraft,phone:value})} locale={locale}/>
        <label className="market-quick-address-wide">{t('Street address','Alamat jalan')}<textarea required minLength={5} maxLength={260} rows={3} autoComplete="street-address" value={addressDraft.addressLine} onChange={event=>{setAddressDraft({...addressDraft,addressLine:event.target.value});if(event.target.value!==String(shipping?.addressLine??'')){setShippingLatitude(null);setShippingLongitude(null)}}}/></label>
        <div className="shipping-cascading-grid market-quick-region-grid market-quick-address-wide">
          <label>{t('Province','Provinsi')}<Select value={addressDraft.province||undefined} onValueChange={value=>{setAddressDraft({...addressDraft,province:value,city:'',district:'',subdistrict:'',postalCode:''});setShippingLatitude(null);setShippingLongitude(null)}}><SelectTrigger><SelectValue placeholder={addressRegionLoading.provinces?t('Loading provinces…','Memuat provinsi…'):t('Select province','Pilih provinsi')}/></SelectTrigger><SelectContent>{addressProvinces.map(item=><SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>)}{addressDraft.province&&!addressProvinces.some(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.province))&&<SelectItem value={addressDraft.province}>{addressDraft.province}</SelectItem>}</SelectContent></Select></label>
          <label>{t('City / Regency','Kota / Kabupaten')}<Select value={addressDraft.city||undefined} disabled={!addressDraft.province||addressRegionLoading.cities} onValueChange={value=>{setAddressDraft({...addressDraft,city:value,district:'',subdistrict:'',postalCode:''});setShippingLatitude(null);setShippingLongitude(null)}}><SelectTrigger><SelectValue placeholder={addressRegionLoading.cities?t('Loading cities…','Memuat kota…'):t('Select city / regency','Pilih kota / kabupaten')}/></SelectTrigger><SelectContent>{addressCities.map(item=><SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>)}{addressDraft.city&&!addressCities.some(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.city))&&<SelectItem value={addressDraft.city}>{addressDraft.city}</SelectItem>}</SelectContent></Select></label>
          <label>{t('District','Kecamatan')}<Select value={addressDraft.district||'__none__'} disabled={!addressDraft.city||addressRegionLoading.districts} onValueChange={val=>{const value=val==='__none__'?'':val;setAddressDraft({...addressDraft,district:value,subdistrict:'',postalCode:''});setShippingLatitude(null);setShippingLongitude(null)}}><SelectTrigger><SelectValue placeholder={addressRegionLoading.districts?t('Loading districts…','Memuat kecamatan…'):t('Select district','Pilih kecamatan')}/></SelectTrigger><SelectContent><SelectItem value="__none__">{addressRegionLoading.districts?t('Loading districts…','Memuat kecamatan…'):t('Select district','Pilih kecamatan')}</SelectItem>{addressDistricts.map(item=><SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>)}{addressDraft.district&&!addressDistricts.some(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.district))&&<SelectItem value={addressDraft.district}>{addressDraft.district}</SelectItem>}</SelectContent></Select></label>
          <label>{t('Sub-district','Kelurahan / Desa')}<Select value={addressDraft.subdistrict||'__none__'} disabled={!addressDraft.district||addressRegionLoading.subdistricts} onValueChange={val=>{const value=val==='__none__'?'':val;const selected=addressSubdistricts.find(item=>item.name===value);setAddressDraft({...addressDraft,subdistrict:value,postalCode:selected?.postalCode?String(selected.postalCode):addressDraft.postalCode});setShippingLatitude(selected?.latitude??null);setShippingLongitude(selected?.longitude??null)}}><SelectTrigger><SelectValue placeholder={addressRegionLoading.subdistricts?t('Loading sub-districts…','Memuat kelurahan/desa…'):t('Select sub-district','Pilih kelurahan / desa')}/></SelectTrigger><SelectContent><SelectItem value="__none__">{addressRegionLoading.subdistricts?t('Loading sub-districts…','Memuat kelurahan/desa…'):t('Select sub-district','Pilih kelurahan / desa')}</SelectItem>{addressSubdistricts.map(item=><SelectItem key={item.id} value={item.name}>{item.name}{item.postalCode?` (${item.postalCode})`:''}</SelectItem>)}{addressDraft.subdistrict&&!addressSubdistricts.some(item=>normalizeQuickRegion(item.name)===normalizeQuickRegion(addressDraft.subdistrict))&&<SelectItem value={addressDraft.subdistrict}>{addressDraft.subdistrict}</SelectItem>}</SelectContent></Select></label>
        </div>
        <label>{t('Postal code','Kode pos')}<input required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} autoComplete="postal-code" value={addressDraft.postalCode} onChange={event=>{const postalCode=event.target.value.replace(/\D/g,'').slice(0,5);setAddressDraft({...addressDraft,postalCode});if(postalCode!==String(shipping?.postalCode??'')){setShippingLatitude(null);setShippingLongitude(null)}}}/></label>
        <fieldset className="market-quick-courier-options"><legend>{t('Couriers you offer','Kurir yang tersedia')}</legend><div className="shipping-presets-row" role="group" aria-label={t('Courier presets','Preset kurir')}><button type="button" className="shipping-preset-btn" onClick={()=>setShippingMethods(Object.keys(QUICK_COURIER_NAMES))}>{t('All','Semua')} (11)</button><button type="button" className="shipping-preset-btn" onClick={()=>setShippingMethods(QUICK_POPULAR_COURIERS)}>{t('Popular','Populer')} (5)</button><button type="button" className="shipping-preset-btn" onClick={()=>setShippingMethods(Object.keys(QUICK_COURIER_NAMES).filter(code=>code!=='grab'&&code!=='gojek'))}>{t('Regular','Reguler')} (9)</button><button type="button" className="shipping-preset-btn" onClick={()=>setShippingMethods(['grab','gojek'])}>{t('Instant','Instan')} (2)</button></div><div>{Object.entries(QUICK_COURIER_NAMES).map(([code,label])=>{const active=shippingMethods.includes(code);const instant=code==='grab'||code==='gojek';return <button type="button" key={code} className={`shipping-method-item market-quick-courier-option ${active?'is-active':''}`} aria-pressed={active} onClick={()=>setShippingMethods(current=>active?current.filter(method=>method!==code):[...current,code])}><span className="shipping-method-main"><span className="shipping-method-title-row"><strong>{label}</strong><span className="shipping-method-badge">{instant?t('Instant','Instan'):t('Regular','Reguler')}</span></span><p>{instant?t('Same-day delivery','Pengiriman di hari yang sama'):t('Regular or express delivery','Pengiriman reguler atau express')}</p></span><span className={`shipping-method-toggle ${active?'is-on':''}`} aria-hidden="true"><span className="shipping-toggle-thumb"/></span></button>})}</div></fieldset>
        <div className="market-quick-map-field"><div><strong>{t('Pin delivery address','Titik alamat pengiriman')}</strong><small>{t('Adjust the pin to your exact address. This also sets the pickup point for instant couriers.','Sesuaikan pin ke alamat Anda. Titik ini juga digunakan untuk kurir instan.')}</small></div><MapPicker latitude={shippingLatitude} longitude={shippingLongitude} onChange={coords=>{setShippingLatitude(coords.lat);setShippingLongitude(coords.lng)}} language={locale} cityHint={[addressDraft.subdistrict,addressDraft.district,addressDraft.city].filter(Boolean).join(', ')||undefined} purpose="delivery"/></div>
        <div className="market-quick-form-actions"><button type="button" className="market-quick-secondary" onClick={()=>setAddressEditing(false)}>{t('Cancel','Batal')}</button><button className="button primary" type="submit" disabled={addressSaving}>{addressSaving?t('Saving…','Menyimpan…'):t('Save address','Simpan alamat')}</button></div>
      </form>}
    </section>}
    {tab==='membership'&&<div className="market-membership-quick">
      {isPro&&<div className="market-membership-active"><Crown size={16} weight="fill"/><span><strong>{t('Market Pro active','Market Pro aktif')}</strong><small>{latestPaidProOrder?.paidAt&&`${t('Since','Sejak')} ${proDate(latestPaidProOrder.paidAt)}${profile.pro_expires_at?' | ':''}`}{profile.pro_expires_at?`${t('Until','Sampai')} ${proDate(String(profile.pro_expires_at))}`:!latestPaidProOrder?.paidAt?t('Active','Aktif'):''}</small></span></div>}
      <MarketMembershipComparison locale={locale} selectedPeriod={selectedProPeriod} freeListings={proPlan?.freeMaxActiveListings??10} monthlyListings={proPlan?.maxActiveListings??500} annualListings={proPlan?.annualMaxActiveListings??1000} freeDays={proPlan?.freeDurationDays??7} proDays={proPlan?.durationDays??30} freeBundle={proPlan?.freeListingLimits??{maxListingCopies:51,maxCopiesPerCard:4,maxCardTypes:51}} monthlyBundle={proPlan?.monthlyListingLimits??{maxListingCopies:75,maxCopiesPerCard:10,maxCardTypes:75}} annualBundle={proPlan?.annualListingLimits??{maxListingCopies:100,maxCopiesPerCard:20,maxCardTypes:100}} freeProductStock={proPlan?.freeProductStock??10} monthlyProductStock={proPlan?.monthlyProductStock??50} annualProductStock={proPlan?.annualProductStock??99} freeFee={proPlan?.freeCommissionPercent??1.75} proFee={proPlan?.commissionPercent??0.75} buyerMinimum={proPlan?.buyerFeeMinimum??2_000} sellerMinimum={proPlan?.sellerFeeMinimum??1_000} monthlyVouchers={proPlan?.shippingVouchersPerMonth??2} annualVouchers={proPlan?.shippingVouchersPerYear??24} freeSocialPosts={proPlan?.freeSocialPostsPerWeek??5} loading={proDetailsLoading}/>
      <p className="market-membership-compare-note">{t(`Each voucher covers ${proPlan?.shippingVoucherSharePercent??50}% of delivery, up to IDR ${(proPlan?.shippingVoucherCap??5000).toLocaleString('en-US')}, on card orders of IDR ${(proPlan?.shippingVoucherMinSubtotal??MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL).toLocaleString('en-US')} or more. Monthly vouchers reset each month; annual vouchers can be used any time during the year.`,`Setiap voucher menanggung ${proPlan?.shippingVoucherSharePercent??50}% ongkir, maksimal IDR ${(proPlan?.shippingVoucherCap??5000).toLocaleString('id-ID')}, untuk pesanan kartu minimal IDR ${(proPlan?.shippingVoucherMinSubtotal??MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL).toLocaleString('id-ID')}. Voucher bulanan diatur ulang setiap bulan; voucher tahunan dapat digunakan kapan saja selama setahun.`)}</p>
      <div className="market-membership-quick-actions">
        {proDetailsLoading?<div className="market-membership-profile-skeleton" role="status" aria-label={t('Loading membership details','Memuat detail keanggotaan')}><i/><i/><i/></div>:<>
        {pendingProOrder&&!pendingProOrder.paymentCreated&&<div className="market-pro-pending-payment" role="status"><strong>{t('You have an unfinished plan checkout','Ada checkout paket yang belum selesai')}</strong><span>{t('Choose a payment method to finish this checkout.','Pilih metode pembayaran untuk menyelesaikan checkout ini.')}</span></div>}
        {!confirmingPro&&(!pendingProOrder?.paymentCreated||proPaymentDismissed)&&<>
          <div className="market-pro-controls-row">
            <div className="market-pro-billing-toggle" role="group" aria-label={t('Membership period','Masa keanggotaan')} hidden={isPro||Boolean(pendingProOrder)}><button type="button" aria-pressed={proBillingPeriod==='monthly'} onClick={()=>setProBillingPeriod('monthly')}>{t('Monthly','Bulanan')}</button><button type="button" aria-pressed={proBillingPeriod==='yearly'} onClick={()=>setProBillingPeriod('yearly')}>{t('Annual','Tahunan')}</button></div>
            {/* USD Pro currency switch hidden while focusing on IDR market
            <div className="market-pro-currency-switch" role="group" aria-label={t('Payment currency','Mata uang pembayaran')}>
              <button type="button" className={proPayCurrency==='IDR'?'is-active':''} aria-pressed={proPayCurrency==='IDR'} onClick={()=>setProPayCurrency('IDR')}>IDR</button>
              <button type="button" className={proPayCurrency==='USD'?'is-active':''} aria-pressed={proPayCurrency==='USD'} onClick={()=>setProPayCurrency('USD')}>USD</button>
            </div>
            */}
          </div>
          {proPayCurrency==='USD'?(
            <>
              <strong className="market-membership-quick-price">${((selectedProPeriod==='yearly'?USD_PRO_PRICING.annualCents:USD_PRO_PRICING.monthlyCents)/100).toFixed(2)}<small> / {selectedProPeriod==='yearly'?t('year','tahun'):t('month','bulan')}</small></strong>
              <div className="market-pro-usd-actions">
                {creditBalanceUsd>=(selectedProPeriod==='yearly'?USD_PRO_PRICING.annualCents:USD_PRO_PRICING.monthlyCents)&&<button type="button" className="button secondary" disabled={polarProLoading} onClick={()=>void startUsdProCheckout('credits')}><Coins size={15}/>{t('Pay with USD Credits','Bayar pakai Kredit USD')}</button>}
                <button type="button" className="button primary" disabled={polarProLoading} onClick={()=>void startUsdProCheckout('polar')}><Crown size={16}/>{polarProLoading?t('Opening checkout…','Membuka checkout…'):t('Pay in USD','Bayar dengan USD')}<ArrowRight size={15}/></button>
              </div>
            </>
          ):(
            <>
              {!pendingProOrder?.paymentCreated&&<><strong className="market-membership-quick-price">{selectedProPrice}<small> / {selectedProPeriod==='yearly'?t('year','tahun'):t('month','bulan')}</small></strong>{selectedProPeriod==='yearly'?<small className="market-membership-intro-note">{proAnnualSavings>0&&<><s>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(proMonthlyStandardAmount*12)}</s> <b className="market-membership-savings">{t(`Save ${proAnnualSavingsLabel} (${proAnnualSavingsPercent}%) vs 12 monthly payments`,`Hemat ${proAnnualSavingsLabel} (${proAnnualSavingsPercent}%) dibandingkan 12 pembayaran bulanan`)}</b>. </>}{t(`${proPlan?.shippingVouchersPerYear??24} vouchers are available to use any time during the year; unused vouchers expire when membership ends.`,`${proPlan?.shippingVouchersPerYear??24} voucher dapat digunakan kapan saja selama setahun; sisa voucher hangus saat masa aktif berakhir.`)}</small>:proIntroTerms&&<small className="market-membership-intro-note">{proIntroTerms}</small>}{!pendingProOrder&&selectedProPeriod==='monthly'&&<MarketIntroOfferProgress compact limit={proPlan?.introOfferLimit} remaining={proPlan?.introOfferSpotsRemaining} endsAt={proPlan?.introOfferEndsAt} locale={locale}/>}</>}<button type="button" className="button primary" onClick={()=>pendingProOrder?.paymentCreated?void beginProCheckout():setConfirmingPro(true)}><Crown size={16}/>{pendingProOrder?.paymentCreated?t('View payment','Lihat pembayaran'):pendingProOrder?t('Finish checkout','Selesaikan checkout'):isPro?t('Extend membership','Perpanjang keanggotaan'):selectedProPeriod==='yearly'?t('Get Market Pro Annual','Pilih Market Pro Tahunan'):t('Get Market Pro','Dapatkan Market Pro')}<ArrowRight size={15}/></button>
            </>
          )}
        </>}
        {confirmingPro&&!proPaymentView&&!pendingProOrder?.paymentCreated&&<div className="market-pro-purchase-confirm" role="group" aria-label={t('Confirm membership checkout','Konfirmasi pembayaran paket')}>
          <div className="market-confirm-summary">
            <div>
              <span className="market-confirm-eyebrow">{t('Order summary','Ringkasan pesanan')}</span>
              <strong>{selectedProPeriod==='yearly'?'Market Pro Annual':'Market Pro'}</strong>
              <small>{pendingProOrder?.paymentCreated?t(`Continue ${paymentInstrumentLabel(pendingProOrder.paymentMethod,pendingProOrder.paymentName,locale)}`,`Lanjutkan ${pendingProOrder.paymentName??pendingProOrder.paymentChannel??'pembayaran'}`):pendingProOrder?t('Finish your existing checkout','Selesaikan checkout yang tertunda'):t(`${selectedProDays} days membership`,`Masa aktif ${selectedProDays} hari`)}</small>
            </div>
            <strong className="market-confirm-amount">{selectedProPrice}</strong>
          </div>
          {!pendingProOrder&&selectedProPeriod==='yearly'?<small className="market-membership-intro-note">{t(`Use ${proPlan?.shippingVouchersPerYear??24} vouchers before the membership ends.`,`Gunakan ${proPlan?.shippingVouchersPerYear??24} voucher sebelum masa aktif berakhir.`)}</small>:!pendingProOrder&&proIntroTerms&&<small className="market-membership-intro-note">{proIntroTerms}</small>}
          {!pendingProOrder&&selectedProPeriod==='monthly'&&<MarketIntroOfferProgress compact limit={proPlan?.introOfferLimit} remaining={proPlan?.introOfferSpotsRemaining} endsAt={proPlan?.introOfferEndsAt} locale={locale}/>}
          {!pendingProOrder&&creditBalance>0&&creditBalance<selectedProAmount&&<label className="market-credits-autorenew-card"><input type="checkbox" checked={proApplyCredits} onChange={event=>setProApplyCredits(event.target.checked)}/><div><strong>{t('Apply VivrePlay Credits','Gunakan Kredit VivrePlay')}</strong><small>{t(`Use ${new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(creditBalance)} and pay remaining ${new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Math.max(0,selectedProAmount-creditBalance))}.`,`Pakai ${new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(creditBalance)} dan bayar sisa ${new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Math.max(0,selectedProAmount-creditBalance))}.`)}</small></div></label>}
          {!pendingProOrder?.paymentCreated&&<MarketPaymentMethodPicker layout="compact" locale={locale} options={proPaymentOptions} unavailableReason={proPlan?.paymentChannelStatus} amount={proApplyCredits&&creditBalance>0&&creditBalance<selectedProAmount?Math.max(0,selectedProAmount-creditBalance):selectedProAmount} selectedMethod={proPayment.method} selectedChannel={proPayment.channel} loading={proPaymentLoading} onChange={(method,channel)=>setProPayment({method,channel})}/>}
          {proPaymentFee>0&&!pendingProOrder?.paymentCreated&&<div className="market-confirm-total"><span>{t('Estimated total','Perkiraan total')}</span><strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format((proApplyCredits&&creditBalance>0&&creditBalance<selectedProAmount?Math.max(0,selectedProAmount-creditBalance):selectedProAmount)+proPaymentFee)}</strong></div>}
          <div className="market-confirm-actions">
            <button type="button" className="market-quick-secondary" onClick={()=>setConfirmingPro(false)}>{t('Back','Kembali')}</button>
            {!pendingProOrder&&creditBalance>=selectedProAmount&&<button type="button" className="button secondary" onClick={()=>void payProWithCredits()} disabled={creditProPaying||proSubmitting}><Coins size={15}/>{creditProPaying?t('Paying…','Membayar…'):t('Pay with Credits','Bayar pakai Kredit')}</button>}
            <button type="button" className="button primary market-confirm-submit" onClick={()=>void beginProCheckout()} disabled={proSubmitting||creditProPaying}>{proSubmitting?t('Opening checkout…','Membuka checkout…'):pendingProOrder?.paymentCreated?t('Continue payment','Lanjutkan pembayaran'):t('Continue to payment','Lanjut ke pembayaran')}<ArrowRight size={15}/></button>
          </div>
        </div>}
        </>}
        {confirmingPro&&pendingProOrder?.paymentCreated&&!proPaymentView&&<div className="market-pro-payment-loading" role="status" aria-live="polite">{proPaymentViewLoading?<VivrePaymentDetailsSkeleton label={t('Loading payment details…','Memuat detail pembayaran…')}/>:<div className="market-pro-pending-payment"><strong>{t('Payment details could not be loaded','Detail pembayaran tidak dapat dimuat')}</strong><span>{proPaymentViewError||t('Try again to reload this payment.','Coba muat ulang pembayaran ini.')}</span><button type="button" className="market-quick-secondary" onClick={()=>void beginProCheckout()} disabled={proSubmitting}>{t('Reload payment details','Muat ulang detail pembayaran')}</button></div>}</div>}
        {confirmingPro&&proPaymentView&&<div className="market-pro-payment-view" aria-label={t('Payment details','Detail pembayaran')}><div className="market-pro-payment-view-heading"><span><Check size={16} weight="bold"/></span><div><strong>{t('Payment details','Detail pembayaran')}</strong><small>{paymentInstrumentLabel(proPaymentView.paymentMethod,proPaymentView.paymentName,locale)}</small></div><VivrePaymentCountdown deadline={proPaymentView.paymentExpiresAt??proPaymentView.expiresAt} locale={locale}/></div>{proPaymentView.paymentNeedsHelp?<PaymentSupportActions locale={locale} orderId={proPaymentView.id} paymentName={proPaymentView.paymentName}/>:proPaymentView.paymentQrImage?<VivreQrisCard compact orderId={proPaymentView.id} qrImageUrl={proPaymentView.paymentQrImage} amount={proPaymentView.paymentTotal??proPaymentView.amount} currency={proPaymentView.currency||'IDR'} locale={locale}/>:proPaymentView.paymentNo?<div className="market-pro-payment-number"><span><small>{proPaymentView.paymentName??t('Payment number','Nomor pembayaran')}</small><strong>{proPaymentView.paymentNo}</strong></span><button type="button" onClick={async()=>{await navigator.clipboard?.writeText(proPaymentView.paymentNo??'');setCopiedProPaymentNo(true);window.setTimeout(()=>setCopiedProPaymentNo(false),1600)}}>{copiedProPaymentNo?<Check size={16}/>:t('Copy','Salin')}</button></div>:proPaymentView.checkoutUrl?<>{proPaymentView.paymentMethod==='cc'&&<p>{t('Enter your card details on the secure payment page.','Masukkan detail kartu di halaman pembayaran yang aman.')}</p>}<a className="button primary market-pro-payment-open" href={proPaymentView.checkoutUrl} target="_blank" rel="noreferrer">{proPaymentView.paymentMethod==='cc'?t('Continue to card payment','Lanjutkan ke pembayaran kartu'):t('Continue payment','Lanjutkan pembayaran')}<ArrowRight size={15}/></a></>:<p>{t('Payment details are being prepared.','Detail pembayaran sedang disiapkan.')}</p>}{proPaymentView.paymentInstructionsUrl&&<div className="market-pro-payment-actions">{proPaymentView.paymentInstructionsUrl&&<a className="button secondary market-pro-payment-instructions" href={proPaymentView.paymentInstructionsUrl} target="_blank" rel="noreferrer">{t('Payment instructions','Petunjuk pembayaran')}<ArrowRight size={13}/></a>}</div>}{proPaymentView.paymentMethod!=='qris'&&Number(proPaymentView.paymentFee)>0&&<div className="market-pro-payment-fee"><span>{t('Payment fee','Biaya pembayaran')}</span><strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:proPaymentView.currency||'IDR',maximumFractionDigits:0}).format(proPaymentView.paymentFee??0)}</strong></div>}<div className="market-pro-payment-total"><span>{t('Total to pay','Total pembayaran')}</span><strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:proPaymentView.currency||'IDR',maximumFractionDigits:0}).format(proPaymentView.paymentTotal??proPaymentView.amount)}</strong></div><button type="button" className="market-quick-secondary" onClick={()=>{setProPaymentView(null);setConfirmingPro(false);setProPaymentDismissed(true)}}>{t('Close','Tutup')}</button></div>}
      </div>
      <section className="market-membership-history"><h3>{t('Plan history','Riwayat paket')}</h3>
        {proDetailsLoading?<div className="market-membership-history-skeleton" role="status" aria-label={t('Loading plan history','Memuat riwayat paket')}><i/><i/></div>:proOrders.length?<div className="market-membership-history-list" role="region" aria-label={t('Plan history list','Daftar riwayat paket')} tabIndex={proOrders.length>1?0:undefined}>{proOrders.map(order=><article className="market-membership-history-row" key={order.id}>
          <span><strong>Market Pro</strong><small>{new Date(order.createdAt).toLocaleDateString(locale==='ID'?'id-ID':'en-US',{year:'numeric',month:'short',day:'numeric'})}</small></span>
          <b>{order.status==='PAID'?t('Paid','Dibayar'):order.status==='PENDING_PAYMENT'?t('Awaiting payment','Menunggu pembayaran'):order.status==='EXPIRED'?t('Expired','Kedaluwarsa'):order.status==='CANCELLED'?t('Cancelled','Dibatalkan'):order.status}</b>
          <strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:order.currency||'IDR',maximumFractionDigits:0}).format(order.amount)}</strong>
          {order.status==='PENDING_PAYMENT'&&!(order.paymentCreated&&order.id===pendingProOrder?.id)&&<button type="button" onClick={()=>{setConfirmingPro(true);if(order.paymentCreated)void beginProCheckout(order);else setProPaymentView(null)}}>{t('Continue','Lanjutkan')}</button>}
        </article>)}</div>:<MarketActivityEmpty title={t('No plan payments yet','Belum ada pembayaran paket')} description={t('Your Market Pro payments will appear here.','Pembayaran Market Pro akan muncul di sini.')}/>}
      </section>
    </div>}
    {tab==='payouts'&&<section className="market-payout-quick">
      <div className="market-payout-balance" aria-live="polite">
        <div><small>{t('Available to withdraw','Saldo tersedia')}</small><strong>{payoutSummary?new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(payoutSummary.available):'-'}</strong></div>
        <span>{t('Processing','Diproses')} <b>{payoutSummary?new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(payoutSummary.reserved):'-'}</b></span>
      </div>
      {Boolean(payoutSummary?.pendingSettlement)&&<p className="market-payout-settlement-note"><span>{t('Waiting for payment settlement','Menunggu penyelesaian pembayaran')}</span><strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(payoutSummary!.pendingSettlement)}</strong>{payoutSummary?.nextSettlementAt&&<small>{t('Estimated availability','Perkiraan tersedia')} {new Intl.DateTimeFormat(locale==='ID'?'id-ID':'en-US',{dateStyle:'medium',timeZone:String(profile.timezone||'Asia/Jakarta')}).format(new Date(payoutSummary.nextSettlementAt))}</small>}</p>}
      {payoutSummary&&payoutAccounts.length>0&&payoutSummary.available>=payoutSummary.minimumPayout&&(()=>{
        const parsedAmount=Math.max(0,Math.round(Number(payoutAmount)||0));
        const feeBreakdown=computePayoutFee({amount:parsedAmount,isPro});
        return <form className="market-payout-request" onSubmit={event=>void requestPayout(event)}>
          <label>{t('Amount','Jumlah')}<IdrInput required value={payoutAmount} onValueChange={setPayoutAmount}/></label>
          <label>{t('Send to','Kirim ke')}<Select value={payoutBankAccountId||undefined} onValueChange={setPayoutBankAccountId}><SelectTrigger><SelectValue placeholder={t('Select account','Pilih rekening')}/></SelectTrigger><SelectContent>{payoutAccounts.map(account=><SelectItem key={account.id} value={account.id}>{account.bankName} {t('ending in','berakhiran')} {account.lastFour}{account.isDefault?`, ${t('Default','Utama')}`:''}</SelectItem>)}</SelectContent></Select></label>
          {parsedAmount>=payoutSummary.minimumPayout&&(
            <p className="market-payout-fee-note" style={{gridColumn:'1/-1',margin:0,fontSize:'11px',color:'var(--muted)',display:'flex',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
              <span>
                {feeBreakdown.fee===0
                  ?(feeBreakdown.freeReason==='pro'?t('Transfer fee: Free (Market Pro)','Biaya transfer: Gratis (Market Pro)'):t('Transfer fee: Free (Rp 50,000+ withdrawal)','Biaya transfer: Gratis (pencairan Rp 50.000+)'))
                  :t('Transfer fee: Rp 2,500 (Free for Rp 50,000+ or Market Pro)','Biaya transfer: Rp 2.500 (Gratis Rp 50.000+ atau Market Pro)')}
              </span>
              <strong style={{color:'var(--ink)'}}>{t('You receive:','Diterima:')} {new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(feeBreakdown.netAmount)}</strong>
            </p>
          )}
          <button className="button primary" type="submit" disabled={payoutRequesting||payoutRequestPending||!payoutBankAccountId||parsedAmount<payoutSummary.minimumPayout||parsedAmount>payoutSummary.available}>{payoutRequesting?t('Requesting…','Meminta…'):payoutRequestPending?t('Withdrawal pending','Pencairan diproses'):t('Request withdrawal','Ajukan pencairan')}</button>
        </form>;
      })()}
      <div className="market-payout-history"><strong>{t('Withdrawal history','Riwayat pencairan')}</strong>{payoutSummary?.requests.length?payoutSummary.requests.slice(0,3).map(request=><div key={request.id}><span>{new Intl.DateTimeFormat(locale==='ID'?'id-ID':'en-US',{dateStyle:'medium',timeZone:String(profile.timezone||'Asia/Jakarta')}).format(new Date(request.createdAt.replace(' ','T')+'Z'))}</span><b>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:request.currency||'IDR',maximumFractionDigits:0}).format(request.amount)}</b><small>{({REQUESTED:t('Requested','Diajukan'),PROCESSING:t('Processing','Diproses'),PAID:t('Paid','Dibayar'),FAILED:t('Failed','Gagal')} as Record<string,string>)[request.status]??request.status}</small></div>):<p>{t('Withdrawals will appear here.','Riwayat pencairan akan muncul di sini.')}</p>}</div>
      <div className="market-payout-quick-heading"><div><strong>{t('Payout accounts','Rekening pencairan')}</strong></div>
        <button type="button" className="market-profile-quick-edit-link" onClick={()=>{setPayoutDraft({id:'',bankName:'',bankCode:'',payoutMethod:'BANK_TRANSFER',accountHolder:String(profile.display_name??''),accountNumber:'',verified:false,inquiryId:'',makeDefault:payoutAccounts.length===0});setPayoutEditing(true)}}><Plus size={15}/>{t('Add account','Tambah rekening')}</button>
      </div>
      {payoutAccounts.length?<div className="market-payout-account-list">{payoutAccounts.map(account=><article className="market-payout-account-row" key={account.id}>
        <PayoutChannelLogo channel={account.bankCode} name={account.bankName} method={account.payoutMethod??'BANK_TRANSFER'} size={24}/><div><strong>{account.bankName}</strong><small>{account.accountHolder} ({account.lastFour}){account.verified?`, ${t('Verified','Terverifikasi')}`:''}</small></div>
        {account.isDefault?<span className="market-payout-default">{t('Default','Utama')}</span>:<button type="button" className="market-profile-quick-edit-link" onClick={async()=>{try{await api('/api/profile/bank-accounts',{id:account.id},'PATCH');await loadPayoutAccounts()}catch(error){toast.error(error instanceof Error?error.message:t('Could not update account','Rekening tidak dapat diperbarui'))}}}>{t('Set default','Jadikan utama')}</button>}
        <button type="button" className="market-quick-vault-edit" aria-label={t('Edit payout account','Ubah rekening pencairan')} onClick={()=>{setPayoutDraft({id:account.id,bankName:account.bankName,bankCode:account.bankCode??'',payoutMethod:account.payoutMethod??'BANK_TRANSFER',accountHolder:account.accountHolder,accountNumber:'',verified:Boolean(account.verified),inquiryId:'',makeDefault:account.isDefault});setPayoutEditing(true)}}><Pencil size={15}/></button>
      </article>)}</div>:!payoutEditing?<MarketActivityEmpty title={t('No payout account','Belum ada rekening')} description={t('Add a bank account to receive sales payouts.','Tambahkan rekening bank untuk menerima hasil penjualan.')} action={<button type="button" className="market-activity-empty-action" onClick={()=>{setPayoutDraft({id:'',bankName:'',bankCode:'',payoutMethod:'BANK_TRANSFER',accountHolder:String(profile.display_name??''),accountNumber:'',verified:false,inquiryId:'',makeDefault:true});setPayoutEditing(true)}}><Plus size={14}/>{t('Add bank account','Tambah rekening bank')}</button>}/>:null}
      {payoutEditing&&<form className="market-quick-profile-form market-payout-quick-form" onSubmit={event=>void savePayout(event)}>
        <label>{t('Bank / e-wallet','Bank / e-wallet')}
          <PayoutChannelPicker channels={payoutChannels} value={payoutDraft.bankCode} locale={locale} onSelect={code=>{if(code==='OTHER'){setPayoutDraft(current=>({...current,bankCode:'OTHER',bankName:'',verified:false,inquiryId:''}));return}const match=payoutChannels.find(c=>c.channel===code);if(match)setPayoutDraft(current=>({...current,bankCode:match.channel,bankName:match.name,payoutMethod:match.method,verified:false,inquiryId:''}))}}/>
          {payoutDraft.bankCode==='OTHER'&&<input required minLength={2} maxLength={80} placeholder={t('Enter bank name','Masukkan nama bank')} value={payoutDraft.bankName} onChange={event=>setPayoutDraft({...payoutDraft,bankName:event.target.value,verified:false,inquiryId:''})}/>}
        </label>
        <label className="market-payout-number-field">{t('Account number','Nomor rekening')}
          <div style={{display:'flex',gap:'8px',alignItems:'center'}}>
            <input style={{flex:1}} required={!payoutDraft.id} inputMode="numeric" minLength={6} maxLength={34} value={payoutDraft.accountNumber} onChange={event=>setPayoutDraft({...payoutDraft,accountNumber:event.target.value.replace(/\D/g,''),verified:false,inquiryId:''})} placeholder={payoutDraft.id?t('Leave blank to keep the current number','Kosongkan untuk tetap memakai nomor saat ini'):''}/>
            {payoutDraft.bankCode&&payoutDraft.bankCode!=='OTHER'&&payoutDraft.accountNumber.length>=6&&<button type="button" className="market-quick-secondary" disabled={payoutInquiring} onClick={()=>void verifyPayoutAccount()}>{payoutInquiring?t('Checking…','Memeriksa…'):payoutDraft.verified?t('Verified ✓','Terverifikasi ✓'):t('Verify','Cek')}</button>}
          </div>
        </label>
        <label>{t('Account holder','Nama pemilik rekening')}<input required minLength={2} maxLength={120} value={payoutDraft.accountHolder} onChange={event=>setPayoutDraft({...payoutDraft,accountHolder:event.target.value,verified:false,inquiryId:''})}/></label>
        <label className="market-payout-default-toggle"><input type="checkbox" checked={payoutDraft.makeDefault} onChange={event=>setPayoutDraft({...payoutDraft,makeDefault:event.target.checked})}/>{t('Use as default payout account','Jadikan rekening pencairan utama')}</label>
        <div className="market-quick-form-actions"><button type="button" className="market-quick-secondary" onClick={()=>setPayoutEditing(false)}>{t('Cancel','Batal')}</button><button type="submit" className="button primary" disabled={payoutSaving||!payoutDraft.bankName}>{payoutSaving?t('Saving…','Menyimpan…'):t('Save account','Simpan rekening')}</button></div>
      </form>}
    </section>}
    {tab==='credits'&&<section className="market-credits-quick">
      <div className="market-payout-balance market-credits-dual-balance" aria-live="polite">
        <div><small>{t('IDR Credits','Kredit IDR')}</small><strong>{creditsLoading?'-':new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(creditBalance)}</strong></div>
        {/* USD Credits balance hidden while focusing on IDR market
        <div><small>{t('USD Credits (Global)','Kredit USD (Global)')}</small><strong>{creditsLoading?'-':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(creditBalanceUsd/100)}</strong></div>
        */}
        <span>{t('Use for Market Pro, Boosts & Checkout','Untuk Market Pro, Boost & Checkout')}</span>
      </div>
      {creditPaymentView?<div className="market-pro-payment-view" aria-label={t('Payment details','Detail pembayaran')}>
        <div className="market-pro-payment-view-heading"><span><Check size={16} weight="bold"/></span><div><strong>{t('Credit top-up payment','Pembayaran isi ulang kredit')}</strong><small>{paymentInstrumentLabel(creditPaymentView.paymentMethod,creditPaymentView.paymentName,locale)}</small></div><VivrePaymentCountdown deadline={creditPaymentView.paymentExpiresAt??creditPaymentView.expiresAt} locale={locale}/></div>
        {creditPaymentView.paymentNeedsHelp?<PaymentSupportActions locale={locale} orderId={creditPaymentView.id} paymentName={creditPaymentView.paymentName}/>:creditPaymentView.paymentQrImage?<VivreQrisCard compact orderId={creditPaymentView.id} qrImageUrl={creditPaymentView.paymentQrImage} amount={creditPaymentView.paymentTotal??creditPaymentView.amount} currency={creditPaymentView.currency||'IDR'} locale={locale}/>:creditPaymentView.paymentNo?<div className="market-pro-payment-number"><span><small>{creditPaymentView.paymentName??t('Payment number','Nomor pembayaran')}</small><strong>{creditPaymentView.paymentNo}</strong></span><button type="button" onClick={async()=>{await navigator.clipboard?.writeText(creditPaymentView.paymentNo??'');setCopiedCreditPaymentNo(true);window.setTimeout(()=>setCopiedCreditPaymentNo(false),1600)}}>{copiedCreditPaymentNo?<Check size={16}/>:t('Copy','Salin')}</button></div>:creditPaymentView.checkoutUrl?<a className="button primary market-pro-payment-open" href={creditPaymentView.checkoutUrl} target="_blank" rel="noreferrer">{creditPaymentView.paymentMethod==='cc'?t('Continue to card payment','Lanjutkan ke pembayaran kartu'):t('Continue payment','Lanjutkan pembayaran')}<ArrowRight size={15}/></a>:<p>{t('Payment details are being prepared.','Detail pembayaran sedang disiapkan.')}</p>}
        <div className="market-pro-payment-total"><span>{t('Total to pay','Total pembayaran')}</span><strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:creditPaymentView.currency||'IDR',maximumFractionDigits:0}).format(creditPaymentView.paymentTotal??creditPaymentView.amount)}</strong></div>
        <div className="market-credits-payment-actions">
          <Link className="market-quick-secondary" href={`/checkout/order/${encodeURIComponent(creditPaymentView.id)}`}>{t('Open full checkout page','Buka halaman checkout lengkap')}<ArrowRight size={14}/></Link>
          <button type="button" className="market-quick-secondary" onClick={()=>setCreditPaymentView(null)}>{t('Done','Selesai')}</button>
        </div>
      </div>:pendingTopupAmount?<div className="market-pro-purchase-confirm" role="group" aria-label={t('Confirm credit top-up','Konfirmasi isi ulang kredit')}>
        <div className="market-confirm-summary">
          <div>
            <span className="market-confirm-eyebrow">{t('Credit top-up','Isi ulang kredit')}</span>
            <strong>{t('VivrePlay IDR Credits','Kredit IDR VivrePlay')}</strong>
            <small>{t('Added instantly after payment','Langsung masuk setelah pembayaran')}</small>
          </div>
          <strong className="market-confirm-amount">{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(pendingTopupAmount)}</strong>
        </div>
        <div className="market-confirm-promo">
          <div className="market-confirm-promo-row">
            <input placeholder={t('Promo or referral code (optional)','Kode promo atau referral (opsional)')} value={promoCodeInput} onChange={event=>setPromoCodeInput(event.target.value.toUpperCase())}/>
            <button type="button" className="market-quick-secondary" disabled={promoApplying} onClick={()=>void checkTopupPromo(pendingTopupAmount,promoCodeInput)}>{promoApplying?t('Checking…','Cek…'):t('Apply','Pakai')}</button>
          </div>
          <div className="market-confirm-promo-actions">
            <button type="button" className="market-confirm-promo-browse" onClick={()=>{void loadAvailablePromos(pendingTopupAmount);setPromoModalOpen(true)}}><Tag size={13}/>{t('Browse promos','Lihat promo')}{availablePromos.length>0?` (${availablePromos.length})`:''}</button>
          </div>
          {promoPreview?.eligible&&<small className="market-confirm-promo-ok">{promoPreview.rewardType==='PRO_DAYS'&&promoPreview.rewardDays?t(`+${promoPreview.rewardDays} days Market Pro (${promoPreview.code}${promoPreview.partnerName?` - ${promoPreview.partnerName}`:''})`,`+${promoPreview.rewardDays} hari Market Pro (${promoPreview.code}${promoPreview.partnerName?` - ${promoPreview.partnerName}`:''})`):t(`+${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(promoPreview.bonusAmount)} bonus credits (${promoPreview.code}${promoPreview.partnerName?` - ${promoPreview.partnerName}`:''})`, `+${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(promoPreview.bonusAmount)} bonus kredit (${promoPreview.code}${promoPreview.partnerName?` - ${promoPreview.partnerName}`:''})`)}</small>}
          {promoPreview&&!promoPreview.eligible&&promoPreview.reason&&<small className="market-confirm-promo-err">{promoPreview.reason}</small>}
        </div>
        <MarketPaymentMethodPicker layout="compact" locale={locale} options={proPaymentOptions} unavailableReason={proPlan?.paymentChannelStatus} amount={pendingTopupAmount} selectedMethod={proPayment.method} selectedChannel={proPayment.channel} loading={proPaymentLoading} onChange={(method,channel)=>setProPayment({method,channel})}/>
        {creditPaymentError&&<p className="checkout-error" role="alert">{creditPaymentError}</p>}
        <div className="market-confirm-actions">
          <button type="button" className="market-quick-secondary" onClick={()=>{setPendingTopupAmount(null);setCreditPaymentError('')}}>{t('Back','Kembali')}</button>
          <button type="button" className="button primary market-confirm-submit" disabled={creditTopupAmount!==null} onClick={()=>void startCreditTopup(pendingTopupAmount)}>{creditTopupAmount!==null?t('Creating payment…','Membuat pembayaran…'):t('Continue to payment','Lanjut ke pembayaran')}<ArrowRight size={15}/></button>
        </div>
      </div>:<div className="market-credits-topup-block">
        <div className="market-credits-topup-head">
          <strong>{t('Top up Credits','Isi ulang Kredit')}</strong>
          {/* USD top-up switch hidden while focusing on IDR market
          <div className="market-category-switch" role="group" aria-label={t('Top-up currency','Mata uang isi ulang')}>
            <button type="button" className={walletCurrency==='IDR'?'is-active':''} aria-pressed={walletCurrency==='IDR'} onClick={()=>setWalletCurrency('IDR')}>IDR</button>
            <button type="button" className={walletCurrency==='USD'?'is-active':''} aria-pressed={walletCurrency==='USD'} onClick={()=>setWalletCurrency('USD')}>USD</button>
          </div>
          */}
        </div>
        {walletCurrency==='IDR'?(
          <>
            {availablePromos.length>0?(
              <div className="market-credits-bonus-banner">
                <div>
                  <strong>{t('Top-up promo available','Promo isi ulang tersedia')}</strong>
                  <small>{availablePromos[0].rewardType==='PRO_DAYS'&&availablePromos[0].rewardDays?t(`Use ${availablePromos[0].code} for +${availablePromos[0].rewardDays} days Market Pro (min. ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(availablePromos[0].minAmount)})`,`Pakai ${availablePromos[0].code} untuk +${availablePromos[0].rewardDays} hari Market Pro (min. ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(availablePromos[0].minAmount)})`):t(`Use ${availablePromos[0].code} for +${availablePromos[0].bonusPercent}% bonus credits up to ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(availablePromos[0].maxBonus)}`,`Pakai ${availablePromos[0].code} untuk bonus kredit +${availablePromos[0].bonusPercent}% hingga ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(availablePromos[0].maxBonus)}`)}</small>
                </div>
                <button type="button" className="market-quick-secondary" onClick={()=>{void loadAvailablePromos();setPromoModalOpen(true)}}>{t('View promos','Lihat promo')}</button>
              </div>
            ):(
              <p className="market-credits-bonus-note">{t('Select an amount below. You can enter or browse promo codes on the next step.','Pilih nominal di bawah. Anda bisa memasukkan atau melihat kode promo di langkah berikutnya.')}</p>
            )}
            <div className="market-credits-topup-grid">
              {CREDIT_TOPUP_PACKAGES.map(pkg=>{
                const matchingPromo=availablePromos.find(p=>p.eligible&&pkg.amount>=p.minAmount);
                const pkgBonus=matchingPromo&&matchingPromo.rewardType==='DISCOUNT'?Math.min(matchingPromo.maxBonus,Math.floor((pkg.amount*matchingPromo.bonusPercent)/100)):0;
                return <button key={pkg.amount} type="button" className="market-credits-topup-btn" disabled={creditTopupAmount!==null} onClick={()=>{setCreditPaymentError('');setPendingTopupAmount(pkg.amount)}}>
                  <strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(pkg.amount)}</strong>
                  {matchingPromo&&matchingPromo.rewardType==='PRO_DAYS'&&matchingPromo.rewardDays>0?(
                    <small className="market-credits-topup-bonus">+{matchingPromo.rewardDays}d Pro</small>
                  ):pkgBonus>0?(
                    <small className="market-credits-topup-bonus">+{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(pkgBonus)} {t('bonus','bonus')}</small>
                  ):(
                    <small>{t('Select','Pilih')}</small>
                  )}
                </button>;
              })}
            </div>
            <form className="market-credits-custom-form" onSubmit={event=>{event.preventDefault();const val=Math.round(Number(customTopupInput));if(!Number.isFinite(val)||val<10_000||val>10_000_000){toast.error(t('Enter an amount between Rp 10,000 and Rp 10,000,000.','Masukkan nominal antara Rp 10.000 hingga Rp 10.000.000.'));return}setCreditPaymentError('');setPendingTopupAmount(val)}}>
              <div className="market-currency-input-wrap">
                <span className="market-currency-badge">IDR</span>
                <IdrInput value={customTopupInput} onValueChange={setCustomTopupInput} placeholder={t('Other amount (min. 10,000)','Nominal lain (min. 10.000)')} aria-label={t('Custom top-up amount (IDR)','Nominal isi ulang lainnya (IDR)')}/>
              </div>
              <button type="submit" className="button secondary">{t('Top up','Isi ulang')}</button>
            </form>
          </>
        ):(
          <>
            <div className="market-credits-topup-grid">
              {USD_CREDIT_TOPUP_PACKAGES.map(pkg=><button key={pkg.amount} type="button" className="market-credits-topup-btn" disabled={polarTopupLoading!==null} onClick={()=>void startUsdCreditTopup(pkg.amount)}>
                <strong>{pkg.label}</strong>
                <small>{polarTopupLoading===pkg.amount?t('Opening…','Membuka…'):t('Select','Pilih')}</small>
              </button>)}
            </div>
            {creditPaymentError&&<p className="checkout-error" role="alert">{creditPaymentError}</p>}
          </>
        )}
      </div>}
      <label className="market-credits-autorenew-card">
        <input type="checkbox" checked={creditAutoRenew} disabled={creditAutoRenewSaving||creditsLoading} onChange={event=>void toggleAutoRenewPro(event.target.checked)}/>
        <div>
          <strong>{t('Auto-renew Market Pro with Credits','Perpanjang otomatis Market Pro pakai Kredit')}</strong>
          <small>{t('Automatically renews your plan before expiry when your Credits balance is sufficient.','Otomatis memperpanjang paket sebelum berakhir jika saldo Kredit mencukupi.')}</small>
        </div>
        <span className={`market-credits-autorenew-pill${creditAutoRenew?' is-on':''}`}>{creditAutoRenew?t('On','Aktif'):t('Off','Nonaktif')}</span>
      </label>
      {pendingCreditOrders.length>0&&!creditPaymentView&&(
        <div className="market-membership-history">
          <h3>{t('Pending top-up payments','Pembayaran isi ulang tertunda')}</h3>
          <div className="market-membership-history-list">
            {pendingCreditOrders.map(order=>(
              <article className="market-membership-history-row" key={order.id}>
                <span>
                  <strong>{t('VivrePlay Credits','Kredit VivrePlay')}</strong>
                  <small>{new Date(order.createdAt.replace(' ','T')+'Z').toLocaleDateString(locale==='ID'?'id-ID':'en-US',{month:'short',day:'numeric'})}</small>
                </span>
                <b>{t('Awaiting payment','Menunggu pembayaran')}</b>
                <strong>{new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:order.currency||'IDR',maximumFractionDigits:0}).format(order.amount)}</strong>
                <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                  <button type="button" className="market-quick-secondary" disabled={resumingCreditOrderId===order.id} onClick={()=>void resumePendingCreditOrder(order)}>
                    {resumingCreditOrderId===order.id?t('Loading…','Memuat…'):t('View payment','Lihat pembayaran')}
                  </button>
                  <button type="button" className="market-quick-secondary" disabled={resumingCreditOrderId===order.id} onClick={()=>void cancelPendingCreditOrder(order.id)}>
                    {t('Cancel','Batal')}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
      <div className="market-payout-history">
        <strong>{t('Recent credit activity','Riwayat kredit terbaru')}</strong>
        {creditLedger.length?creditLedger.slice(0,6).map(entry=>{
          const val=Number(entry.delta??entry.amount??0);
          const curr=entry.currency==='USD'?'USD':'IDR';
          const formatted=curr==='USD'
            ?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(Math.abs(val)/100)
            :new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Math.abs(val));
          return <div key={entry.id}>
            <span>{entry.description}</span>
            <b className={val>=0?'is-positive':'is-negative'}>{val>=0?'+':'-'}{formatted}</b>
            <small>{new Date(entry.createdAt.replace(' ','T')+'Z').toLocaleDateString(locale==='ID'?'id-ID':'en-US',{month:'short',day:'numeric'})}</small>
          </div>;
        }):<p>{t('Top-ups and credit spends will appear here.','Isi ulang dan pemakaian kredit akan muncul di sini.')}</p>}
      </div>
    </section>}
    {tab==='socials'&&<section className="market-socials-quick">
      <ProfileSocialsPanel language={locale} onNotice={msg=>toast.success(msg)} onError={msg=>toast.error(msg)} onOpenPro={()=>setTab('membership')}/>
    </section>}
    <Link className="market-quick-secondary" href="/profile">{t('Full profile settings','Pengaturan profil lengkap')}<ArrowRight size={15}/></Link>
    <Dialog open={promoModalOpen} onOpenChange={setPromoModalOpen}>
      <DialogContent className="market-promo-modal">
        <DialogHeader>
          <DialogTitle>{t('Available promo codes','Kode promo tersedia')}</DialogTitle>
          <DialogDescription>{t('Select an active promo to apply to your IDR Credit top-up.','Pilih promo aktif untuk diterapkan pada isi ulang Kredit IDR.')}</DialogDescription>
        </DialogHeader>
        {availablePromosLoading?(
          <p className="market-credits-bonus-note">{t('Loading promos…','Memuat promo…')}</p>
        ):availablePromos.length?(
          <div className="market-promo-modal-list">
            {availablePromos.map(promo=>(
              <div className="market-promo-modal-row" key={promo.code}>
                <div className="market-promo-modal-copy">
                  <div className="market-promo-modal-head">
                    <span className="market-promo-code-chip">{promo.code}</span>
                    <strong>{promo.title}</strong>
                  </div>
                  <small>
                    {promo.rewardType==='PRO_DAYS'&&promo.rewardDays
                      ?t(`+${promo.rewardDays} days Market Pro`,`+${promo.rewardDays} hari Market Pro`)
                      :t(`+${promo.bonusPercent}% bonus credits up to ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(promo.maxBonus)}`,`+${promo.bonusPercent}% bonus kredit hingga ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(promo.maxBonus)}`)}
                    {promo.minAmount>0?` (min. ${new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(promo.minAmount)})`:''}
                  </small>
                  {!promo.eligible&&promo.reason&&<small className="market-confirm-promo-err">{promo.reason}</small>}
                </div>
                <button
                  type="button"
                  className="button secondary"
                  disabled={!promo.eligible}
                  onClick={()=>{
                    const targetAmount=pendingTopupAmount??Math.max(promo.minAmount,100_000);
                    if(!pendingTopupAmount)setPendingTopupAmount(targetAmount);
                    setPromoCodeInput(promo.code);
                    setPromoModalOpen(false);
                    void checkTopupPromo(targetAmount,promo.code);
                  }}
                >
                  {t('Use','Pakai')}
                </button>
              </div>
            ))}
          </div>
        ):(
          <div className="market-promo-modal-empty">
            <strong>{t('No public promo codes active right now','Belum ada kode promo publik yang aktif saat ini')}</strong>
            <small>{t('You can still enter a partner or referral code in the text field.','Anda tetap bisa memasukkan kode partner atau referral pada kolom teks.')}</small>
          </div>
        )}
      </DialogContent>
    </Dialog>
  </div>;
}
