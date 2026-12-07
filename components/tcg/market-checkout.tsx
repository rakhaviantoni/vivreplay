'use client';
import {productConditionLabel} from '@/lib/market/product-conditions';
import {generalMarketCategoryLabel} from '@/lib/market/general-products';

import {useRouteLocale} from '@/components/locale-provider';
import Link from '@/components/ui/localized-link';
import {MarketPaymentPreview} from './market-payment-preview';
import {MarketPaymentMethodPicker,estimatePaymentFee,defaultPaymentOptions,type PaymentOption} from './market-payment-method-picker';
import {useSearchParams} from 'next/navigation';
import {useLocalizedRouter as useRouter} from '@/lib/use-localized-router';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeftIcon as ArrowLeft,MapPinIcon as MapPin,MinusIcon as Minus,PlusIcon as Plus,ShieldCheckIcon as ShieldCheck,ShoppingCartIcon as Cart,TagIcon as Tag,TruckIcon as Truck,XIcon as X} from '@phosphor-icons/react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {formatMoney,Listing} from '@/packages/domain';
import {cardFor,Card} from '@/packages/card-data/catalog';
import {api,useAccount} from '@/lib/client';
import {CardArt} from './card-art';
import {onePieceVariantLabel} from './vault/views/printing-labels';
import {MarketBuyerFeeCapTable} from '@/components/tcg/market-buyer-fee-cap-table';
import {PhoneInput} from '@/components/tcg/phone-input';
import {MapPicker} from '@/components/tcg/map-picker';
import {toast} from 'sonner';
import {isBiteshipAreaId} from '@/lib/shipping/biteship-area';
import {loadShippingRegionOptions,type ShippingRegionOption} from '@/lib/shipping/region-options';
import {marketListingPath} from '@/lib/market/listing-url';
import {MARKET_BUYER_FEE_MINIMUM,getMarketBuyerFeeCap,calculateBuyerServiceFee,calculateEffectiveBuyerFee,MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL,MARKET_PRO_SHIPPING_VOUCHER_SHARE,MARKET_PRO_SHIPPING_VOUCHER_CAP} from '@/lib/market/policy';
import {formatDeliveryAddress} from '@/lib/market/address-format';

type Origin={addressLine:string;city:string;postalCode:string;areaId:string|null;recipientName:string|null;phone:string|null;latitude?:number|null;longitude?:number|null;regionNames?:{province?:string;city?:string;district?:string;subdistrict?:string}};
type Rate={courier_name:string;courier_service_name:string;courier_code:string;courier_service_code:string;company:string;type:string;price:number;baseShippingFee?:number;insuranceFee?:number;insuranceValue?:number;insuranceMandatory?:boolean;duration?:string};
type CheckoutLine={printingId:string;quantity:number;unitAmount?:number;sealedProductId?:string;generalProduct?:{category:string;brand?:string;model?:string};condition?:string;notes?:string;photoIds?:string[];photoUrls?:string[];parcel?:{weight:number;length:number;width:number;height:number}};
type CartLine={listingId:string;listingTitle:string;items:CheckoutLine[]};

function CheckoutCourierLogo({code}:{code:string}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[code]);
  return <span className={`checkout-rate-logo${failed?' is-fallback':''}`} aria-hidden="true">
    {failed?<Truck size={18}/>:<img src={`/api/market-assets/couriers/${encodeURIComponent(code.toLowerCase())}`} alt="" loading="lazy" onError={()=>setFailed(true)}/>}
  </span>;
}

export function MarketCheckout(){
  const params=useSearchParams();
  const router=useRouter();
  const {data:account,loading:accountLoading,error:accountError}=useAccount();
  const cartMode=params.get('cart')==='1';
  const requestedListingsParam=params.get('listings')??'';
  const hasLegacyListingParam=params.has('listings');
  const [storedCartSelection,setStoredCartSelection]=useState<string[]|null>(null);
  const [cartSelectionReady,setCartSelectionReady]=useState(!cartMode);
  const hasRequestedListings=hasLegacyListingParam||Boolean(storedCartSelection?.length);
  const requestedListingIds=useMemo(()=>{const raw=hasLegacyListingParam?requestedListingsParam:(storedCartSelection??[]).join(',');return [...new Set(raw.split(',').filter(id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))]},[hasLegacyListingParam,requestedListingsParam,storedCartSelection]);
  const [cartLines,setCartLines]=useState<CartLine[]>([]);const [cartReady,setCartReady]=useState(!cartMode);
  const activeCartLines=useMemo(()=>cartMode&&hasRequestedListings?cartLines.filter(line=>requestedListingIds.includes(line.listingId)):cartLines,[cartMode,hasRequestedListings,cartLines,requestedListingIds]);
  const listingId=params.get('listing')??cartLines[0]?.listingId??'';
  const offerId=params.get('offer')??'';
  const rawItems=params.get('items')??'';
  const items=useMemo<CheckoutLine[]>(()=>{try{const parsed=JSON.parse(rawItems) as CheckoutLine[];return Array.isArray(parsed)?parsed:[]}catch{return []}},[rawItems]);
  const [listing,setListing]=useState<Listing>();
  const [cartListings,setCartListings]=useState<Listing[]>([]);
  const orderListingId=cartMode?cartListings[0]?.id??'':listingId;
  const [origin,setOrigin]=useState<Origin>();
  const [rates,setRates]=useState<Rate[]>([]);
  const [selectedRate,setSelectedRate]=useState('');
  const [loading,setLoading]=useState(true);
  const [checkoutAvailable,setCheckoutAvailable]=useState(false);
  const [paymentOptions,setPaymentOptions]=useState<PaymentOption[]>(defaultPaymentOptions);
  const [paymentChannelStatus,setPaymentChannelStatus]=useState<'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready'>('not_configured');
  const [selectedPaymentMethod,setSelectedPaymentMethod]=useState<PaymentOption['method']>('qris');
  const [selectedPaymentChannel,setSelectedPaymentChannel]=useState('mpm');
  const selectedPaymentChoice=useRef<{method:PaymentOption['method'];channel:string}>({method:'qris',channel:'mpm'});
  const [buyerTier,setBuyerTier]=useState<'free'|'pro'>('free');
  const [buyerFeeMinimum,setBuyerFeeMinimum]=useState(MARKET_BUYER_FEE_MINIMUM);
  const [buyerFeePercent,setBuyerFeePercent]=useState(1.75);
  const [standardBuyerFeePercent,setStandardBuyerFeePercent]=useState(1.75);
  const [proBuyerFeePercent,setProBuyerFeePercent]=useState(0.75);
  const [voucherMinimum,setVoucherMinimum]=useState(MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL);
  const [shippingVouchersRemaining,setShippingVouchersRemaining]=useState(0);
  const [shippingVoucherPeriod,setShippingVoucherPeriod]=useState<'annual'|'monthly'|'none'>('none');
  const [useShippingVoucher,setUseShippingVoucher]=useState(true);
  const [useShippingInsurance,setUseShippingInsurance]=useState(false);
  const [quoting,setQuoting]=useState(false);
  const [submitting,setSubmitting]=useState(false);
  const [creditBalance,setCreditBalance]=useState<number|null>(null);
  const [applyCredits,setApplyCredits]=useState(false);
  const [promoCodeInput,setPromoCodeInput]=useState('');
  const [promoApplying,setPromoApplying]=useState(false);
  const [promoPreview,setPromoPreview]=useState<{eligible:boolean;code:string|null;rewardType?:'DISCOUNT'|'PRO_DAYS';rewardDays?:number;bonusAmount:number;partnerName?:string|null;reason?:string}|null>(null);
  const [availablePromos,setAvailablePromos]=useState<Array<{code:string;title:string;rewardType:'DISCOUNT'|'PRO_DAYS';rewardDays:number;bonusPercent:number;maxBonus:number;minAmount:number;eligible:boolean;bonusAmount:number;reason?:string}>>([]);
  const [promoModalOpen,setPromoModalOpen]=useState(false);
  useEffect(()=>{
    if(!account)return;
    fetch('/api/market/credits',{cache:'no-store'}).then(r=>(r.ok?r.json():null) as Promise<{balance?:number}|null>).then(d=>{if(d&&typeof d.balance==='number')setCreditBalance(d.balance)}).catch(()=>undefined);
    fetch('/api/market/credits/promo?list=1',{cache:'no-store'}).then(r=>(r.ok?r.json():null) as Promise<{promos?:typeof availablePromos}|null>).then(d=>{if(d&&Array.isArray(d.promos))setAvailablePromos(d.promos)}).catch(()=>undefined);
  },[account]);
  const [error,setError]=useState('');
  const [quoteError,setQuoteError]=useState('');
  const [detailsError,setDetailsError]=useState('');
  const [cartUnavailableError,setCartUnavailableError]=useState(false);
  const [contactName,setContactName]=useState('');
  const [contactPhone,setContactPhone]=useState('');
  const [savingContact,setSavingContact]=useState(false);
  const [editingContact,setEditingContact]=useState(false);
  const [editingAddress,setEditingAddress]=useState(false);
  const [addressDraft,setAddressDraft]=useState({recipientName:'',phone:'',addressLine:'',city:'',postalCode:'',province:'',district:'',subdistrict:''});
  const [addressProvinces,setAddressProvinces]=useState<ShippingRegionOption[]>([]);
  const [addressCities,setAddressCities]=useState<ShippingRegionOption[]>([]);
  const [addressDistricts,setAddressDistricts]=useState<ShippingRegionOption[]>([]);
  const [addressSubdistricts,setAddressSubdistricts]=useState<ShippingRegionOption[]>([]);
  const [addressRegionLoading,setAddressRegionLoading]=useState({provinces:false,cities:false,districts:false,subdistricts:false});
  const [addressLatitude,setAddressLatitude]=useState<number|null>(null);
  const [addressLongitude,setAddressLongitude]=useState<number|null>(null);
  const [savingAddress,setSavingAddress]=useState(false);
  const autoQuoteKey=useRef('');
  const quoteRequest=useRef<AbortController|null>(null);

  const [locale,setLocale]=useState<'EN'|'ID'>(useRouteLocale());
  const id=locale==='ID';
  const t=(en:string,idText:string)=>id?idText:en;
  const addressReady=Boolean(origin&&origin.addressLine.trim()&&origin.city.trim()&&/^\d{5}$/.test(origin.postalCode));

  useEffect(()=>{const sync=()=>setLocale(window.localStorage.getItem('vivreplay-locale')==='ID'?'ID':'EN');const onLocale=(event:Event)=>setLocale((event as CustomEvent<'EN'|'ID'>).detail==='ID'?'ID':'EN');sync();window.addEventListener('vivreplay:locale',onLocale);return()=>window.removeEventListener('vivreplay:locale',onLocale)},[]);
  useEffect(()=>{if(!cartMode){setCartSelectionReady(true);return}try{const raw=window.sessionStorage.getItem('vivreplay-market-checkout-listings-v1');const parsed=raw?JSON.parse(raw) as unknown:[];setStoredCartSelection(Array.isArray(parsed)?[...new Set(parsed.filter((id):id is string=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))].slice(0,10):[])}catch{setStoredCartSelection([])}finally{setCartSelectionReady(true)}},[cartMode]);
  useEffect(()=>{
    let active=true;
    const refreshPaymentChannels=async()=>{
      if(document.visibilityState==='hidden')return;
      try{
        const response=await fetch('/api/checkout/market',{cache:'no-store'});
        if(!response.ok)return;
        const result=await response.json() as {paymentChannels?:PaymentOption[];paymentChannelStatus?:typeof paymentChannelStatus};
        if(!active)return;
        const options=Array.isArray(result.paymentChannels)?result.paymentChannels:[];
        setPaymentOptions(options);
        setPaymentChannelStatus(result.paymentChannelStatus??(options.length?'ready':'provider_unavailable'));
        if(!options.some(option=>option.method===selectedPaymentChoice.current.method&&option.channel===selectedPaymentChoice.current.channel)){
          const preferred=options.find(option=>option.method==='qris')??options[0];
          if(preferred){selectedPaymentChoice.current={method:preferred.method,channel:preferred.channel};setSelectedPaymentMethod(preferred.method);setSelectedPaymentChannel(preferred.channel)}
        }
      }catch{
        if(active){setPaymentOptions(current=>{if(current.length)return current;setPaymentChannelStatus('provider_unavailable');return [];})}
      }
    };
    const timer=window.setInterval(()=>void refreshPaymentChannels(),30_000);
    document.addEventListener('visibilitychange',refreshPaymentChannels);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',refreshPaymentChannels)};
  },[]);
  useEffect(()=>{if(!cartMode||!hasLegacyListingParam)return;const ids=[...new Set(requestedListingsParam.split(',').filter(id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))];if(!ids.length||ids.length>10||ids.length!==requestedListingsParam.split(',').length)return;try{window.sessionStorage.setItem('vivreplay-market-checkout-listings-v1',JSON.stringify(ids))}catch{}setStoredCartSelection(ids);router.replace('/checkout/market?cart=1')},[cartMode,hasLegacyListingParam,requestedListingsParam,router]);
  useEffect(()=>{if(!cartMode)return;try{const cart=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'null');const lines=Array.isArray(cart?.lines)?cart.lines.filter((line:CartLine)=>typeof line?.listingId==='string'&&Array.isArray(line.items)&&line.items.length).map((line:CartLine)=>({listingId:line.listingId,listingTitle:typeof line.listingTitle==='string'?line.listingTitle:'',items:line.items.filter(item=>typeof item?.printingId==='string'&&Number.isInteger(item.quantity)&&item.quantity>0).map(item=>({printingId:item.printingId,quantity:item.quantity,unitAmount:item.unitAmount}))})):[];setCartLines(lines);window.localStorage.setItem('vivreplay-market-cart-v1',JSON.stringify({lines}))}catch{setCartLines([])}finally{setCartReady(true)}},[cartMode]);
  useEffect(()=>{
    if(accountLoading||(cartMode&&(!cartReady||!cartSelectionReady)))return;
    if(cartMode&&hasLegacyListingParam&&(requestedListingIds.length>10||requestedListingIds.length!==requestedListingsParam.split(',').length)){setDetailsError(t('The selected cart items are invalid. Review your cart and choose again.','Item keranjang yang dipilih tidak valid. Periksa keranjang dan pilih lagi.'));setCartUnavailableError(true);setLoading(false);return;}
    if(!account){setLoading(false);return;}
    setLoading(true);setDetailsError('');setCartUnavailableError(false);
    let active=true;
    const selectedCartLines=cartMode?activeCartLines:[];
    const listingsRequest=cartMode&&!selectedCartLines.length?Promise.resolve({listings:[] as Listing[]}):api<{listings:Listing[]}>(cartMode?`/api/listings?ids=${encodeURIComponent(selectedCartLines.map(line=>line.listingId).join(','))}`:'/api/listings',undefined,'GET');
    Promise.all([
      listingsRequest,
      api<{origin:Origin|null}>('/api/shipping/origin',undefined,'GET'),
      api<{available:boolean;sandbox?:boolean;paymentChannels?:PaymentOption[];paymentChannelStatus?:typeof paymentChannelStatus;buyerTier?:'free'|'pro';buyerFeeMinimum?:number;serviceFeePercent?:number;buyerFeePercent?:number;standardBuyerFeePercent?:number;proBuyerFeePercent?:number;shippingVoucherMinSubtotal?:number;shippingVouchersRemaining?:number;shippingVoucherPeriod?:'annual'|'monthly'|'none'}>('/api/checkout/market',undefined,'GET'),
    ]).then(([market,shipping,checkout])=>{
      if(!active)return;
      const checkoutLines=selectedCartLines;
      if(cartMode&&requestedListingIds.length&&checkoutLines.length!==requestedListingIds.length){setCartUnavailableError(true);throw new Error(t('A listing in your cart sold or closed before checkout. Review your cart to remove it or change the quantities.','Salah satu listing di keranjang terjual atau ditutup sebelum checkout. Periksa keranjang untuk menghapusnya atau mengubah jumlah kartu.'));}
      const selectedListings=cartMode?checkoutLines.map(line=>market.listings.find(row=>row.id===line.listingId)).filter((row):row is Listing=>Boolean(row)):[market.listings.find(row=>row.id===listingId)].filter((row):row is Listing=>Boolean(row));
      if(cartMode&&selectedListings.length!==checkoutLines.length){setCartUnavailableError(true);throw new Error(t('A listing in your cart sold or closed before checkout. Review your cart to remove it or change the quantities.','Salah satu listing di keranjang terjual atau ditutup sebelum checkout. Periksa keranjang untuk menghapusnya atau mengubah jumlah kartu.'));}setCartListings(selectedListings);setListing(selectedListings[0]);
      setOrigin(shipping.origin??undefined);
      setCheckoutAvailable(checkout.available);
      const options=Array.isArray(checkout.paymentChannels)?checkout.paymentChannels:defaultPaymentOptions;
      setPaymentOptions(options);
      setPaymentChannelStatus(checkout.paymentChannelStatus??(options.length?'ready':'provider_unavailable'));
      if(options.length&&!options.some(option=>option.method===selectedPaymentChoice.current.method&&option.channel===selectedPaymentChoice.current.channel)){
        const qris=options.find(option=>option.method==='qris');
        const first=qris??options[0];
        selectedPaymentChoice.current={method:first.method,channel:first.channel};
        setSelectedPaymentMethod(first.method);setSelectedPaymentChannel(first.channel);
      }
      setBuyerTier(checkout.buyerTier==='pro'?'pro':'free');
      setBuyerFeeMinimum(checkout.buyerFeeMinimum??MARKET_BUYER_FEE_MINIMUM);
      setBuyerFeePercent(checkout.serviceFeePercent??checkout.buyerFeePercent??1.75);
      setStandardBuyerFeePercent(checkout.standardBuyerFeePercent??1.75);
      setProBuyerFeePercent(checkout.proBuyerFeePercent??0.75);
      setVoucherMinimum(checkout.shippingVoucherMinSubtotal??MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL);
      setShippingVouchersRemaining(checkout.shippingVouchersRemaining??0);
      setShippingVoucherPeriod(checkout.shippingVoucherPeriod??'none');
    }).catch(cause=>{if(active)setDetailsError(cause instanceof Error?cause.message:'Checkout details could not load.')}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[account?.profile.id,accountLoading,listingId,cartMode,cartReady,cartSelectionReady,activeCartLines,requestedListingIds,hasRequestedListings,hasLegacyListingParam,requestedListingsParam]);

  const selectedCards=useMemo(()=>{
    const sourceLines=cartMode?activeCartLines.map(line=>({listing:cartListings.find(row=>row.id===line.listingId),items:line.items})).filter(line=>line.listing):[{listing,items}];
    return sourceLines.flatMap(({listing:source,items:sourceItems})=>sourceItems.map(selected=>{
      const cardItems=source?.items??[];
      const item=cardItems.find(entry=>entry.printingId===selected.printingId);
      const card=(source?.printingId===selected.printingId?source.card:item?.card??cardFor(selected.printingId)) as Card|undefined;
      const bundleQuantity=cardItems.reduce((total,entry)=>total+entry.quantity,0)||source?.quantity||1;
      const fallbackUnitAmount=source?Math.max(1,Math.floor(source.amount/bundleQuantity)):0;
      return {listingId:source?.id,listingTitle:source?.title,printingId:selected.printingId,quantity:selected.quantity,card,unitAmount:selected.unitAmount&&selected.unitAmount>0?selected.unitAmount:item?.unitAmount&&item.unitAmount>0?item.unitAmount:fallbackUnitAmount,condition:selected.condition??item?.condition??source?.condition??'NM',sealedProductId:selected.sealedProductId??item?.sealedProductId,generalProduct:item?.generalProduct,photoUrl:selected.photoUrls?.[0]??(selected.photoIds?.[0]?`/api/market/product-photos/${encodeURIComponent(selected.photoIds[0])}`:undefined)??item?.photoUrls?.[0],parcel:selected.parcel??item?.parcel};
    }));
  },[items,listing,cartMode,activeCartLines,cartListings]);
  const hasSealedProducts=selectedCards.some(item=>Boolean(item.sealedProductId));
  const hasCards=selectedCards.some(item=>!item.sealedProductId&&!item.generalProduct);
  const hasMixedItems=hasSealedProducts&&hasCards;
  const checkoutGroups=useMemo(()=>{
    const groups=new Map<string,{id:string;title:string;items:typeof selectedCards}>();
    for(const item of selectedCards){const key=item.listingId??listing?.id??'listing';const group=groups.get(key)??{id:key,title:item.listingTitle??listing?.title??'',items:[]};group.items.push(item);groups.set(key,group)}
    return [...groups.values()];
  },[selectedCards,listing?.id,listing?.title]);
  const subtotal=selectedCards.reduce((sum,item)=>sum+item.unitAmount*item.quantity,0);
  const buyerServiceFeePercent=buyerFeePercent;
  const sellerCoversFee=cartMode?(cartListings.length>0&&cartListings.every(item=>Boolean(item.sellerCoversBuyerFee))):Boolean(listing?.sellerCoversBuyerFee);
  const feeCalc=calculateEffectiveBuyerFee({
    subtotal,
    baseBuyerFeePercent:standardBuyerFeePercent,
    proBuyerFeePercent,
    buyerFeeMinimum,
    buyerIsPro:buyerTier==='pro',
    applyCredits,
    sellerCoversBuyerFee:sellerCoversFee,
  });
  const fullCreditsFeeCalc=calculateEffectiveBuyerFee({
    subtotal,
    baseBuyerFeePercent:standardBuyerFeePercent,
    proBuyerFeePercent,
    buyerFeeMinimum,
    buyerIsPro:buyerTier==='pro',
    payWithCredits:true,
    sellerCoversBuyerFee:sellerCoversFee,
  });
  const buyerServiceFee=feeCalc.effectiveFee;
  const fullCreditsTotal=Math.max(0,subtotal+(rates.find(rate=>`${rate.courier_code}:${rate.courier_service_code}`===selectedRate)?.price??0)+fullCreditsFeeCalc.effectiveFee);
  const buyerFeeCap=getMarketBuyerFeeCap(subtotal);
  const displayFeePercent=feeCalc.effectiveFee<feeCalc.baseFee?standardBuyerFeePercent:buyerServiceFeePercent;
  const buyerFeeLabel=t(`Market service fee (${displayFeePercent}%)`,`Biaya layanan Market (${displayFeePercent.toLocaleString('id-ID')}%)`);
  const currentRate=rates.find(rate=>`${rate.courier_code}:${rate.courier_service_code}`===selectedRate);
  const voucherEligible=buyerTier==='pro'&&shippingVouchersRemaining>0&&subtotal>=voucherMinimum;
  const baseShippingFee=currentRate?.baseShippingFee??currentRate?.price??0;
  const insuranceFee=currentRate?.insuranceFee??0;
  const includedInsuranceFee=currentRate?.insuranceMandatory?insuranceFee:0;
  const optionalInsuranceFee=currentRate&&!currentRate.insuranceMandatory&&useShippingInsurance?insuranceFee:0;
  const shippingTotal=baseShippingFee+includedInsuranceFee+optionalInsuranceFee;
  const shippingDiscount=voucherEligible&&useShippingVoucher&&currentRate?Math.min(Math.round(baseShippingFee*MARKET_PRO_SHIPPING_VOUCHER_SHARE),MARKET_PRO_SHIPPING_VOUCHER_CAP):0;
  const selectedPaymentOption=paymentOptions.find(option=>option.method===selectedPaymentMethod&&option.channel===selectedPaymentChannel);
  const promoDiscount=promoPreview?.eligible?Math.min(buyerServiceFee,promoPreview.bonusAmount):0;
  const paymentBaseTotal=Math.max(0,subtotal+shippingTotal-shippingDiscount+buyerServiceFee-promoDiscount);
  const estimatedGatewayFee=estimatePaymentFee(selectedPaymentOption,paymentBaseTotal);
  const applyCheckoutPromo=useCallback(async(code:string)=>{
    const cleaned=code.trim().toUpperCase();
    if(!cleaned){setPromoPreview(null);return;}
    setPromoApplying(true);
    try{
      const res=await fetch(`/api/market/credits/promo?scope=checkout&amount=${subtotal}&buyerServiceFee=${buyerServiceFee}&code=${encodeURIComponent(cleaned)}`,{cache:'no-store'});
      if(res.ok){setPromoPreview(await res.json());}
    }catch{}finally{setPromoApplying(false);}
  },[subtotal,buyerServiceFee]);
  const courierName=(name:string)=>({jne:'JNE Express',jnt:'J&T Express',sicepat:'SiCepat Ekspres',anteraja:'Anteraja',tiki:'TIKI',pos:'Pos Indonesia',lion:'Lion Parcel',ninja:'Ninja Xpress',wahana:'Wahana Express',grab:'GrabExpress',gojek:'GoSend'}[name]??name);

  const loadQuotes=useCallback(async(forceRefresh=false)=>{
    if(!listing||!orderListingId||!origin||(!/^\d{5}$/.test(origin.postalCode)&&!isBiteshipAreaId(origin.areaId))||!selectedCards.length){setQuoteError(t('Choose a valid listing and delivery address first.','Pilih listing dan alamat pengiriman yang valid.'));return}
    quoteRequest.current?.abort();
    const controller=new AbortController();quoteRequest.current=controller;
    setQuoting(true);setQuoteError('');setRates([]);setSelectedRate('');setUseShippingInsurance(false);
    try{
      const response=await fetch('/api/shipping/quotes',{signal:controller.signal,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({listingId:orderListingId,offerId:offerId||undefined,lines:cartMode?activeCartLines.map(line=>({listingId:line.listingId,items:line.items})):undefined,items,destinationAreaId:origin.areaId,destinationPostalCode:origin.postalCode,refresh:forceRefresh})});
      const result=await response.json() as {pricing?:Rate[];error?:string};
      if(controller.signal.aborted)return;
      if(!response.ok)throw new Error(result.error??t('Shipping rates could not be loaded.','Ongkir tidak dapat dimuat.'));
      const options=result.pricing??[];setRates(options);if(options[0])setSelectedRate(`${options[0].courier_code}:${options[0].courier_service_code}`);
      if(!options.length)throw new Error(t('No delivery services are available for this address. Update the address or ask the seller for help.','Tidak ada layanan pengiriman untuk alamat ini. Perbarui alamat atau hubungi penjual.'));
    }catch(cause){if(!controller.signal.aborted)setQuoteError(cause instanceof Error?cause.message:t('Shipping rates could not be loaded.','Ongkir tidak dapat dimuat.'))}finally{if(quoteRequest.current===controller){setQuoting(false);quoteRequest.current=null;}}
  },[listing,origin,items,selectedCards,orderListingId,locale,cartMode,activeCartLines,offerId]);

  useEffect(()=>{
    if(!listing||!origin||!addressReady||!selectedCards.length)return;
    const key=JSON.stringify({buyer:account?.profile.id,listingId:orderListingId,items:selectedCards.map(item=>[item.listingId,item.printingId,item.quantity]),postal:origin.postalCode,area:origin.areaId,latitude:origin.latitude,longitude:origin.longitude});
    if(autoQuoteKey.current!==key){autoQuoteKey.current=key;void loadQuotes();}
  },[account?.profile.id,listing,origin,addressReady,items,selectedCards,orderListingId,loadQuotes]);
  useEffect(()=>()=>{quoteRequest.current?.abort();},[]);
  useEffect(()=>{setContactName(origin?.recipientName||account?.profile.display_name||'');setContactPhone(origin?.phone||'');},[origin?.recipientName,origin?.phone,account?.profile.display_name]);
  useEffect(()=>{if(editingAddress||!addressReady){setAddressDraft({recipientName:origin?.recipientName||account?.profile.display_name||'',phone:origin?.phone||account?.profile.phone||'',addressLine:origin?.addressLine||'',city:origin?.regionNames?.city||origin?.city||'',postalCode:origin?.postalCode||'',province:origin?.regionNames?.province||'',district:origin?.regionNames?.district||'',subdistrict:origin?.regionNames?.subdistrict||''});setAddressLatitude(origin?.latitude??null);setAddressLongitude(origin?.longitude??null)}},[editingAddress,addressReady,origin,account?.profile.display_name,account?.profile.phone]);
  useEffect(()=>{let active=true;setAddressRegionLoading(current=>({...current,provinces:true}));void loadShippingRegionOptions('provinces',undefined,{}).then(options=>{if(active)setAddressProvinces(options)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,provinces:false}))});return()=>{active=false}},[]);
  useEffect(()=>{if(!addressDraft.province){setAddressCities([]);return}let active=true;setAddressRegionLoading(current=>({...current,cities:true}));const parent=addressProvinces.find(item=>item.name===addressDraft.province)?.id;void loadShippingRegionOptions('regencies',parent,{province:addressDraft.province}).then(options=>{if(active)setAddressCities(options)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,cities:false}))});return()=>{active=false}},[addressDraft.province,addressProvinces]);
  useEffect(()=>{if(!addressDraft.city){setAddressDistricts([]);return}let active=true;setAddressRegionLoading(current=>({...current,districts:true}));const parent=addressCities.find(item=>item.name===addressDraft.city)?.id;void loadShippingRegionOptions('districts',parent,{province:addressDraft.province,city:addressDraft.city}).then(options=>{if(active)setAddressDistricts(options)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,districts:false}))});return()=>{active=false}},[addressDraft.province,addressDraft.city,addressCities]);
  useEffect(()=>{if(!addressDraft.district){setAddressSubdistricts([]);return}let active=true;setAddressRegionLoading(current=>({...current,subdistricts:true}));const parent=addressDistricts.find(item=>item.name===addressDraft.district)?.id;void loadShippingRegionOptions('villages',parent,{province:addressDraft.province,city:addressDraft.city,district:addressDraft.district}).then(options=>{if(active)setAddressSubdistricts(options)}).finally(()=>{if(active)setAddressRegionLoading(current=>({...current,subdistricts:false}))});return()=>{active=false}},[addressDraft.province,addressDraft.city,addressDraft.district,addressDistricts]);
  const saveAddress=async(event:React.FormEvent)=>{
    event.preventDefault();setSavingAddress(true);setError('');setQuoteError('');
    try{
      const samePostal=origin?.postalCode===addressDraft.postalCode;
      await api('/api/shipping/origin',{recipientName:addressDraft.recipientName,phone:addressDraft.phone,addressLine:addressDraft.addressLine,city:addressDraft.city,postalCode:addressDraft.postalCode,areaId:samePostal?origin.areaId:null,latitude:addressLatitude,longitude:addressLongitude,regions:{province:addressDraft.province,city:addressDraft.city,district:addressDraft.district,subdistrict:addressDraft.subdistrict},shippingMethods:(origin as (Origin&{shippingMethods?:string[]})|undefined)?.shippingMethods},'POST');
      setOrigin({addressLine:addressDraft.addressLine,city:addressDraft.city,postalCode:addressDraft.postalCode,areaId:samePostal?origin.areaId:null,latitude:addressLatitude,longitude:addressLongitude,recipientName:addressDraft.recipientName,phone:addressDraft.phone,regionNames:{province:addressDraft.province,city:addressDraft.city,district:addressDraft.district,subdistrict:addressDraft.subdistrict}});
      window.dispatchEvent(new Event('vivreplay:shipping-updated'));
      setEditingAddress(false);setEditingContact(false);setRates([]);setSelectedRate('');autoQuoteKey.current='';toast.success(t('Delivery address saved','Alamat pengiriman disimpan'));
    }catch(cause){setError(cause instanceof Error?cause.message:t('Could not save the delivery address. Check the fields and try again.','Alamat pengiriman gagal disimpan. Periksa kembali isian Anda.'))}
    finally{setSavingAddress(false)}
  };
  const contactDigits=(origin?.phone??'').replace(/\D/g,'');
  const contactComplete=Boolean(contactDigits.length>=8&&contactDigits.length<=16&&(origin?.recipientName?.trim()||account?.profile.display_name));
  const saveContact=async(event:React.FormEvent)=>{
    event.preventDefault();setSavingContact(true);setError('');
    try{const saved=await api<{recipientName:string;phone:string}>('/api/shipping/origin',{recipientName:contactName,phone:contactPhone},'PATCH');setOrigin(current=>current?{...current,recipientName:saved.recipientName,phone:saved.phone}:current);window.dispatchEvent(new Event('vivreplay:shipping-updated'));setEditingContact(false);toast.success(t('Delivery contact saved','Kontak pengiriman disimpan'));}
    catch{setError(t('The delivery contact could not be saved. Check the name and phone number.','Kontak pengiriman gagal disimpan. Periksa nama dan nomor telepon.'));}
    finally{setSavingContact(false);}
  };
  const onAddressMapChange=useCallback((coords:{lat:number;lng:number})=>{setAddressLatitude(coords.lat);setAddressLongitude(coords.lng)},[]);
  const chooseDelivery=()=>{if(editingAddress||!addressReady){setEditingAddress(true);document.querySelector('.checkout-address-editor')?.scrollIntoView({behavior:'smooth',block:'start'});return}const panel=document.getElementById('checkout-delivery-services');panel?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});panel?.focus({preventScroll:true});};
  const updateCartQuantity=(sourceListingId:string,printingId:string,quantity:number)=>{const source=cartListings.find(row=>row.id===sourceListingId);const cap=source?.items?.filter(item=>item.printingId===printingId).reduce((total,item)=>total+item.quantity,0)??99;quantity=Math.min(99,cap,quantity);const next=cartLines.map(line=>line.listingId===sourceListingId?{...line,items:line.items.map(item=>item.printingId===printingId?{...item,quantity}:item).filter(item=>item.quantity>0)}:line).filter(line=>line.items.length>0);setCartLines(next);let storedLines:CartLine[]=[];try{const stored=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'{"lines":[]}') as {lines?:CartLine[]};storedLines=Array.isArray(stored.lines)?stored.lines:[]}catch{}const selectedIds=new Set(cartLines.map(line=>line.listingId));const selectedById=new Map(next.map(line=>[line.listingId,line]));const allLines=storedLines.flatMap(line=>{if(!selectedIds.has(line.listingId))return[line];const updated=selectedById.get(line.listingId);return updated?[updated]:[]});window.localStorage.setItem('vivreplay-market-cart-v1',JSON.stringify({lines:allLines}));window.dispatchEvent(new Event('vivreplay:market-cart-updated'));autoQuoteKey.current='';};

  const startCheckout=async(payWithCredits=false)=>{
    if(!currentRate)return;
    if(!payWithCredits&&!selectedPaymentOption){setError(t('Choose an available payment method to continue.','Pilih metode pembayaran yang tersedia untuk melanjutkan.'));return;}
    setSubmitting(true);setError('');
    try{
      const response=await fetch('/api/checkout/market',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({listingId:orderListingId,offerId:offerId||undefined,items:cartMode?selectedCards.map(item=>({printingId:item.printingId,quantity:item.quantity,listingId:item.listingId})):items,lines:cartMode?activeCartLines.map(line=>({listingId:line.listingId,items:line.items})):undefined,courierName:currentRate.courier_name,courierServiceName:currentRate.courier_service_name,courierCode:currentRate.courier_code,courierServiceCode:currentRate.courier_service_code,courierType:currentRate.type,shippingFee:shippingTotal,shippingInsurance:useShippingInsurance,useShippingVoucher,payWithCredits,applyCredits:!payWithCredits&&applyCredits,promoCode:promoPreview?.eligible&&promoPreview.code?promoPreview.code:undefined,paymentMethod:selectedPaymentOption?.method??'qris',paymentChannel:selectedPaymentOption?.channel??'mpm'})});
      const result=await response.json() as {checkoutUrl?:string;error?:string};
      if(response.status===409&&result.error?.includes('delivery fee changed')){await loadQuotes(true);throw new Error(t('Delivery fees changed. Review the updated options before paying.','Ongkir berubah. Periksa opsi terbaru sebelum membayar.'));}
      if(!response.ok||!result.checkoutUrl)throw new Error(result.error??t('Checkout could not be started.','Checkout tidak dapat dimulai.'));
      if(cartMode){const stored=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'{"lines":[]}') as {lines?:CartLine[]};const completedIds=new Set(activeCartLines.map(line=>line.listingId));const remaining=(stored.lines??[]).filter(line=>!completedIds.has(line.listingId));window.localStorage.setItem('vivreplay-market-cart-v1',JSON.stringify({lines:remaining}));window.sessionStorage.removeItem('vivreplay-market-checkout-listings-v1');window.dispatchEvent(new Event('vivreplay:market-cart-updated'));}
      router.push(result.checkoutUrl);
    }catch(cause){const message=cause instanceof Error?cause.message:t('Checkout could not be started.','Checkout tidak dapat dimulai.');setError(message);toast.error(message);setSubmitting(false)}
  };

  if(loading||accountLoading||(cartMode&&!cartReady))return <main className="page vivre-checkout-page"><div className="checkout-loading"><i/><span>{t('Loading your checkout…','Memuat checkout…')}</span></div></main>;
  if(detailsError||accountError)return <main className="page vivre-checkout-page"><section className="checkout-message"><h1>{cartUnavailableError?t('Your cart needs an update','Perbarui keranjang Anda'):t('Checkout could not load','Checkout gagal dimuat')}</h1><p>{detailsError||t('Please refresh to load the listing and delivery address.','Muat ulang untuk memuat listing dan alamat pengiriman.')}</p><div className="checkout-error-actions">{cartMode&&<button className="button" onClick={()=>window.dispatchEvent(new Event('vivreplay:open-market-cart'))}><Cart size={17}/>{t('Review cart','Periksa keranjang')}</button>}<button className="button secondary" onClick={()=>window.location.reload()}>{t('Try again','Coba lagi')}</button></div></section></main>;
  if(!account)return <main className="page vivre-checkout-page"><section className="checkout-message checkout-auth-message"><ShieldCheck size={24}/><div className="checkout-message-content"><h1>{t('Sign in to check out','Masuk untuk checkout')}</h1><p>{t('Your delivery address and order are tied to your VivrePlay account.','Alamat pengiriman dan pesanan terhubung dengan akun VivrePlay Anda.')}</p><button className="button" onClick={()=>window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}))}>{t('Sign in','Masuk')}</button></div></section></main>;
  if(!listing||!selectedCards.length)return <main className="page vivre-checkout-page"><section className="checkout-message"><h1>{cartMode?t('Your cart is empty','Keranjang Anda kosong'):t('Listing unavailable','Listing tidak tersedia')}</h1><p>{cartMode?t('Browse listings to add cards.','Lihat listing untuk menambahkan kartu.'):t('Browse Market for other listings.','Cari listing lain di Market.')}</p><Link className="button" href="/market"><ArrowLeft size={16}/>{t('Back to Market','Kembali ke Market')}</Link></section></main>;

  return <main className="page vivre-checkout-page">
    <Link href={cartMode?'/market':marketListingPath('',listingId)} className="back-link"><ArrowLeft size={16}/>{cartMode?t('Back to Market','Kembali ke Market'):t('Back to listing','Kembali ke listing')}</Link>
    <header className="checkout-page-heading"><div><h1>{t('Review your order','Periksa pesanan')}</h1><p>{hasMixedItems?t('Check the items, delivery address, and total before paying.','Periksa item, alamat pengiriman, dan total sebelum membayar.'):hasSealedProducts?t('Check the products, delivery address, and total before paying.','Periksa produk, alamat pengiriman, dan total sebelum membayar.'):t('Check the cards, delivery address, and total before paying.','Periksa kartu, alamat pengiriman, dan total sebelum membayar.')}</p></div></header>
    <div className="checkout-layout">
      <section className="checkout-panel checkout-order-summary"><header className="checkout-order-summary-heading"><h2>{cartMode?t('Items in your order','Item dalam pesanan'):t('Items in this listing','Item di listing ini')}</h2>{cartMode&&<span>{t(`${selectedCards.reduce((sum,item)=>sum+item.quantity,0)} items`,`${selectedCards.reduce((sum,item)=>sum+item.quantity,0)} item`)}</span>}</header>
        <div className="checkout-items">{checkoutGroups.map(group=>{
          const sourceListing=cartListings.find(row=>row.id===group.id)??listing;
          return <section className="checkout-listing-group" key={group.id}>
            <header className="checkout-listing-group-heading"><div className="checkout-listing-group-copy"><strong>{group.title}</strong><small><span>{sourceListing.seller}</span>{sourceListing.city&&<span><MapPin size={12}/>{sourceListing.city}</span>}</small></div></header>
            {group.items.map(item=>{
              const card=item.card??sourceListing?.items?.find(entry=>entry.printingId===item.printingId)?.card??(item.printingId===sourceListing?.printingId?sourceListing.card:undefined);
              const variant=card?.variant?onePieceVariantLabel(card.variant,card.setCode,card.printingCode):'';
              const itemName=card?.name||item.listingTitle||listing.title;
              const itemNumber=card?.gameSlug==='pokemon'&&card.localCardNumber
                ? `${card.setCode?`${card.setCode} `:''}${card.localCardNumber}`
                : card?(card.printingCode?.replace(/_p\d+$/i,'')||card.code).replace(/^PK-/i,''):'';
              const numberContainsSet=Boolean(card?.setCode&&itemNumber.toUpperCase().replace(/[^A-Z0-9]/g,'').includes(card.setCode.toUpperCase().replace(/[^A-Z0-9]/g,'')));
              const displayVariant=id&&/^Alt art$/i.test(variant)?'Ilustrasi alternatif':variant;
              return <div className="checkout-item-row" key={`${item.listingId}-${item.printingId}`}>
                <div className="checkout-item-art">{card?<CardArt card={card} small/>:item.photoUrl?<img src={item.photoUrl} alt="" loading="lazy"/>:<span aria-hidden="true"/>}</div>
                <div className="checkout-item-copy">
                  <strong>{itemName}</strong>
                  <small className="checkout-item-meta">
                    {item.generalProduct?<><span>{generalMarketCategoryLabel(item.generalProduct.category,locale)}</span>{item.generalProduct.brand&&<span>{item.generalProduct.brand}</span>}{item.generalProduct.model&&<span>{item.generalProduct.model}</span>}</>:<>{itemNumber&&<span>{itemNumber}</span>}{card?.language&&<span>{card.language}</span>}{displayVariant&&displayVariant!=='Standard'&&<span>{displayVariant}</span>}{card?.setCode&&!numberContainsSet&&<span>{card.setCode}</span>}</>}
                    <span>{item.sealedProductId?productConditionLabel(item.condition,locale):item.condition}</span>
                  </small>
                  {cartMode&&<div className="checkout-cart-quantity"><button type="button" aria-label={t('Remove one','Kurangi satu')} disabled={item.quantity<=1} onClick={()=>updateCartQuantity(item.listingId!,item.printingId,item.quantity-1)}><Minus size={14}/></button><b>{item.quantity}</b><button type="button" aria-label={t('Add one','Tambah satu')} onClick={()=>updateCartQuantity(item.listingId!,item.printingId,item.quantity+1)}><Plus size={14}/></button><button type="button" className="checkout-cart-remove" onClick={()=>updateCartQuantity(item.listingId!,item.printingId,0)}><X size={13}/>{t('Remove','Hapus')}</button></div>}
                </div>
                <b>{formatMoney(item.unitAmount*item.quantity,listing.currency)}</b>
              </div>;
            })}
          </section>;
        })}</div>
        <dl className="checkout-totals"><div><dt>{hasMixedItems?t('Items','Item'):hasSealedProducts?t('Products','Produk'):t('Cards','Kartu')}</dt><dd>{formatMoney(subtotal,listing.currency)}</dd></div><div><dt>{t('Delivery','Pengiriman')}</dt><dd><button type="button" className="checkout-delivery-action" aria-controls={addressReady&&!editingAddress?'checkout-delivery-services':undefined} onClick={chooseDelivery}>{currentRate&&addressReady&&!editingAddress?`${formatMoney(baseShippingFee,listing.currency)} - ${t('Change','Ubah')}`:quoting?t('Loading rates…','Memuat ongkir…'):addressReady&&!editingAddress?t('Choose a service','Pilih layanan'):editingAddress?t('Save delivery address','Simpan alamat pengiriman'):t('Add delivery address','Tambahkan alamat pengiriman')}</button></dd></div>{(optionalInsuranceFee>0||includedInsuranceFee>0)&&<div><dt>{t('Shipping insurance','Asuransi pengiriman')}{currentRate?.insuranceMandatory&&<small className="checkout-insurance-included">{t('Required for this service','Wajib untuk layanan ini')}</small>}</dt><dd>{formatMoney(optionalInsuranceFee+includedInsuranceFee,listing.currency)}</dd></div>}{voucherEligible&&addressReady&&!editingAddress&&currentRate&&<div className="checkout-pro-voucher-choice"><dt><label><input type="checkbox" checked={useShippingVoucher} onChange={event=>setUseShippingVoucher(event.target.checked)}/><span>{t('Use a Pro delivery voucher','Gunakan voucher ongkir Pro')}<small>{shippingVoucherPeriod==='annual'?t(`${shippingVouchersRemaining} left for your annual plan. 50% off, up to ${formatMoney(MARKET_PRO_SHIPPING_VOUCHER_CAP,'IDR')}`,`${shippingVouchersRemaining} tersisa untuk paket tahunan. Diskon 50%, maksimal ${formatMoney(MARKET_PRO_SHIPPING_VOUCHER_CAP,'IDR')}`):t(`${shippingVouchersRemaining} left this month. 50% off, up to ${formatMoney(MARKET_PRO_SHIPPING_VOUCHER_CAP,'IDR')}`,`${shippingVouchersRemaining} tersisa bulan ini. Diskon 50%, maksimal ${formatMoney(MARKET_PRO_SHIPPING_VOUCHER_CAP,'IDR')}`)}</small></span></label></dt><dd>{shippingDiscount>0?`−${formatMoney(shippingDiscount,listing.currency)}`:formatMoney(0,listing.currency)}</dd></div>}<div><dt>{buyerFeeLabel}</dt><dd>{feeCalc.effectiveFee<feeCalc.baseFee?<><s style={{opacity:.55,marginRight:6}}>{formatMoney(feeCalc.baseFee,listing.currency)}</s>{formatMoney(buyerServiceFee,listing.currency)}</>:formatMoney(buyerServiceFee,listing.currency)}</dd></div>{promoDiscount>0&&<div><dt>{t(`Promo (${promoPreview?.code})`,`Promo (${promoPreview?.code})`)}</dt><dd>−{formatMoney(promoDiscount,listing.currency)}</dd></div>}{applyCredits&&creditBalance&&creditBalance<paymentBaseTotal&&<div><dt>{t('VivrePlay Credits','Kredit VivrePlay')}</dt><dd>−{formatMoney(creditBalance,listing.currency)}</dd></div>}{selectedPaymentOption&&selectedPaymentOption.method!=='qris'&&<div><dt>{t('Payment fee (estimate)','Perkiraan biaya pembayaran')}</dt><dd>{formatMoney(estimatedGatewayFee,listing.currency)}</dd></div>}<div className="checkout-grand-total"><dt>{t('Total','Total')}</dt><dd>{formatMoney(Math.max(0,paymentBaseTotal-(applyCredits&&creditBalance&&creditBalance<paymentBaseTotal?creditBalance:0))+estimatedGatewayFee,listing.currency)}</dd></div></dl>
        <div style={{margin:'8px 0',padding:'8px 10px',borderRadius:'8px',border:'1px solid color-mix(in srgb, #2f9b67 28%, var(--line))',background:'color-mix(in srgb, #2f9b67 8%, var(--surface))',fontSize:'11.5px',lineHeight:1.4,color:'var(--ink)'}}>
          {feeCalc.waiverReason==='seller_covered'
            ?<strong style={{color:'#20754a'}}>{t('Seller covers your service fee (Rp 0 buyer fee)','Penjual menanggung biaya layanan Anda (Rp 0 biaya pembeli)')}</strong>
            :feeCalc.waiverReason==='pro'
              ?<strong style={{color:'#20754a'}}>{t(`Market Pro perk: ${proBuyerFeePercent}% buyer service fee applied!`,`Keuntungan Market Pro: Biaya layanan pembeli ${proBuyerFeePercent}% diterapkan!`)}</strong>
              :feeCalc.waiverReason==='credits_partial'
                ?<strong style={{color:'#20754a'}}>{t('VivrePlay Credits perk: 25% off buyer service fee applied!','Keuntungan Kredit VivrePlay: Diskon 25% biaya layanan diterapkan!')}</strong>
                :<span>{t(`Tip: Pay in full with VivrePlay Credits (50% off fee) or join Market Pro (${proBuyerFeePercent}% fee).`,`Tips: Bayar penuh pakai Kredit VivrePlay (diskon 50% biaya) atau gabung Market Pro (biaya ${proBuyerFeePercent}%).`)}</span>}
        </div>
        <div style={{display:'grid',gap:'6px',marginTop:'10px',marginBottom:'10px'}}>
          <div style={{display:'flex',gap:'8px',alignItems:'center'}}>
            <input style={{flex:1,minHeight:'36px',padding:'6px 10px',border:'1px solid var(--line)',borderRadius:'7px',background:'var(--surface-raised)',color:'var(--ink)',fontSize:'13px'}} placeholder={t('Promo or referral code (optional)','Kode promo atau referral (opsional)')} value={promoCodeInput} onChange={event=>setPromoCodeInput(event.target.value.toUpperCase())}/>
            <button type="button" className="button secondary" disabled={promoApplying} onClick={()=>void applyCheckoutPromo(promoCodeInput)}>{promoApplying?t('Checking…','Cek…'):t('Apply','Pakai')}</button>
          </div>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
            <button type="button" onClick={()=>setPromoModalOpen(true)} style={{display:'inline-flex',alignItems:'center',gap:5,padding:0,border:0,background:'transparent',color:'var(--accent)',fontSize:'12px',fontWeight:700,cursor:'pointer'}}><Tag size={13}/>{t('Browse promos','Lihat promo')}{availablePromos.length>0?` (${availablePromos.length})`:''}</button>
          </div>
          {promoPreview?.eligible&&<small style={{color:'#24724b',fontWeight:600}}>{promoPreview.rewardType==='PRO_DAYS'&&promoPreview.rewardDays?t(`+${promoPreview.rewardDays} days Market Pro included (${promoPreview.code})`,`+${promoPreview.rewardDays} hari Market Pro (${promoPreview.code})`):t(`Service fee discount −${formatMoney(promoDiscount,listing.currency)} (${promoPreview.code})`,`Diskon biaya layanan −${formatMoney(promoDiscount,listing.currency)} (${promoPreview.code})`)}</small>}
          {promoPreview&&!promoPreview.eligible&&promoPreview.reason&&<small style={{color:'var(--muted)'}}>{promoPreview.reason}</small>}
        </div>
        <details className="checkout-fee-details"><summary>{t('How the service fee is calculated','Cara menghitung biaya layanan')}</summary><p>{t(`The fee is ${buyerServiceFeePercent}% of the ${hasMixedItems?'item':hasSealedProducts?'product':'card'} subtotal, with a ${formatMoney(buyerFeeMinimum,'IDR')} minimum and a cap of ${formatMoney(buyerFeeCap,'IDR')} for this subtotal. Delivery is separate.`,`Biaya sebesar ${buyerServiceFeePercent}% dari subtotal ${hasMixedItems?'item':hasSealedProducts?'produk':'kartu'}, minimum ${formatMoney(buyerFeeMinimum,'IDR')} dan maksimal ${formatMoney(buyerFeeCap,'IDR')} untuk subtotal ini. Ongkir dihitung terpisah.`)}</p><MarketBuyerFeeCapTable locale={locale==='ID'?'id':'en'} minimum={buyerFeeMinimum} className="checkout-fee-cap-table"/></details>
      </section>
      <section className="checkout-panel checkout-delivery-panel"><div className="checkout-section-title"><MapPin size={18}/><div><h2>{t('Delivery address','Alamat pengiriman')}</h2></div></div>
        {origin&&addressReady&&!editingAddress?<div className="checkout-address-card"><strong>{origin.recipientName||account.profile?.display_name}{origin.phone&&` - ${origin.phone}`}</strong><p>{formatDeliveryAddress([origin.addressLine,origin.regionNames?.subdistrict,origin.regionNames?.district,origin.regionNames?.city||origin.city,origin.postalCode])}</p><button type="button" className="checkout-inline-link" onClick={()=>setEditingAddress(true)}>{t('Edit delivery details','Ubah detail pengiriman')}</button>
          {(!contactComplete||editingContact)&&<form className="checkout-contact-form form-stack" onSubmit={saveContact}><h3>{t('Delivery contact','Kontak pengiriman')}</h3><div className="form-row"><label>{t('Recipient name','Nama penerima')}<input required minLength={2} maxLength={100} autoComplete="name" value={contactName} onChange={event=>setContactName(event.target.value)}/></label><PhoneInput required label={t('Phone number','Nomor telepon')} autoComplete="tel" value={contactPhone} onChange={setContactPhone} locale={id?'ID':'EN'}/></div><button type="submit" className="button secondary" disabled={savingContact}>{savingContact?t('Saving…','Menyimpan…'):t('Save delivery contact','Simpan kontak pengiriman')}</button></form>}
        </div>:null}
        {editingAddress||!addressReady?<form className="checkout-address-editor" onSubmit={event=>void saveAddress(event)}>
          <div className="checkout-address-editor-heading"><strong>{t('Delivery details','Detail pengiriman')}</strong>{origin&&<button type="button" className="checkout-inline-link" onClick={()=>setEditingAddress(false)}>{t('Cancel','Batal')}</button>}</div>
          <div className="checkout-address-fields">
            <label>{t('Recipient','Penerima')}<input autoComplete="name" required minLength={2} maxLength={100} value={addressDraft.recipientName} onChange={event=>setAddressDraft({...addressDraft,recipientName:event.target.value})}/></label>
            <PhoneInput required label={t('Phone','Nomor telepon')} autoComplete="tel" value={addressDraft.phone} onChange={phone=>setAddressDraft({...addressDraft,phone})} locale={id?'ID':'EN'}/>
            <label className="checkout-address-wide">{t('Street, building, unit, or house number','Jalan, gedung, nomor unit atau rumah')}<textarea autoComplete="street-address" required minLength={5} maxLength={260} rows={3} value={addressDraft.addressLine} onChange={event=>setAddressDraft({...addressDraft,addressLine:event.target.value})}/></label>
            <label>{t('Province','Provinsi')}<select required value={addressDraft.province} onChange={event=>{const province=event.target.value;const selected=addressProvinces.find(option=>option.name===province);setAddressDraft({...addressDraft,province,city:'',district:'',subdistrict:'',postalCode:''});setAddressLatitude(selected?.latitude??null);setAddressLongitude(selected?.longitude??null)}}><option value="">{addressRegionLoading.provinces?t('Loading provinces…','Memuat provinsi…'):t('Select province','Pilih provinsi')}</option>{addressProvinces.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}</select></label>
            <label>{t('City / Regency','Kota / Kabupaten')}<select required disabled={!addressDraft.province||addressRegionLoading.cities} value={addressDraft.city} onChange={event=>{const city=event.target.value;const selected=addressCities.find(option=>option.name===city);setAddressDraft({...addressDraft,city,district:'',subdistrict:'',postalCode:''});setAddressLatitude(selected?.latitude??addressLatitude);setAddressLongitude(selected?.longitude??addressLongitude)}}><option value="">{addressRegionLoading.cities?t('Loading cities…','Memuat kota…'):t('Select city / regency','Pilih kota / kabupaten')}</option>{addressCities.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}</select></label>
            <label>{t('District','Kecamatan')}<select disabled={!addressDraft.city||addressRegionLoading.districts} value={addressDraft.district} onChange={event=>{const district=event.target.value;const selected=addressDistricts.find(option=>option.name===district);setAddressDraft({...addressDraft,district,subdistrict:'',postalCode:''});if(selected?.latitude!=null)setAddressLatitude(selected.latitude);if(selected?.longitude!=null)setAddressLongitude(selected.longitude)}}><option value="">{addressRegionLoading.districts?t('Loading districts…','Memuat kecamatan…'):t('Select district (optional)','Pilih kecamatan (opsional)')}</option>{addressDistricts.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}</select></label>
            <label>{t('Sub-district','Kelurahan / Desa')}<select disabled={!addressDraft.district||addressRegionLoading.subdistricts} value={addressDraft.subdistrict} onChange={event=>{const subdistrict=event.target.value;const selected=addressSubdistricts.find(option=>option.name===subdistrict);setAddressDraft({...addressDraft,subdistrict,postalCode:selected?.postalCode?String(selected.postalCode):addressDraft.postalCode});if(selected?.latitude!=null)setAddressLatitude(selected.latitude);if(selected?.longitude!=null)setAddressLongitude(selected.longitude)}}><option value="">{addressRegionLoading.subdistricts?t('Loading villages…','Memuat kelurahan…'):t('Select sub-district (optional)','Pilih kelurahan / desa (opsional)')}</option>{addressSubdistricts.map(option=><option key={option.id} value={option.name}>{option.name}{option.postalCode?` (${option.postalCode})`:''}</option>)}</select></label>
            <label>{t('Postal code','Kode pos')}<input inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{5}" maxLength={5} required value={addressDraft.postalCode} onChange={event=>setAddressDraft({...addressDraft,postalCode:event.target.value.replace(/\D/g,'').slice(0,5)})}/></label>
          </div>
          <small>{t('Add your unit or house number, RT/RW, and a nearby landmark.','Tambahkan nomor unit atau rumah, RT/RW, dan patokan terdekat.')}</small>
          <div className="checkout-address-map"><MapPicker latitude={addressLatitude} longitude={addressLongitude} onChange={onAddressMapChange} language={locale} cityHint={[addressDraft.subdistrict,addressDraft.district,addressDraft.city].filter(Boolean).join(', ')||undefined} purpose="delivery"/></div>
          <button type="submit" className="button secondary" disabled={savingAddress}>{savingAddress?t('Saving address…','Menyimpan alamat…'):t('Save and check delivery rates','Simpan dan cek ongkir')}</button>
        </form>:null}

        {addressReady&&!editingAddress&&<>
          <div className="checkout-quote-row" id="checkout-delivery-services" tabIndex={-1}><div className="checkout-section-title"><Truck size={18}/><h2>{t('Delivery options','Opsi pengiriman')}</h2></div></div>
          {quoting&&<div className="shipping-options-skeleton" role="status" aria-label={t('Loading shipping options','Memuat opsi pengiriman')}>{[0,1,2].map(index=><div key={index}><span><i/><i/></span><i/></div>)}</div>}
          {!quoting&&rates.length>0&&<div className="checkout-rate-list">{rates.map(rate=>{const key=`${rate.courier_code}:${rate.courier_service_code}`;return <label key={key} className={selectedRate===key?'is-selected':''}><input type="radio" name="shipping-rate" value={key} aria-label={`${courierName(rate.courier_code)}, ${rate.courier_service_name}`} checked={selectedRate===key} onChange={()=>{setSelectedRate(key);setUseShippingInsurance(false)}}/><CheckoutCourierLogo code={rate.courier_code}/><span><strong>{rate.courier_service_name}</strong>{rate.duration&&<small>{rate.duration}</small>}{rate.insuranceMandatory&&<small>{t('Insurance included','Asuransi sudah termasuk')}</small>}</span><b>{formatMoney(rate.price,listing.currency)}</b></label>})}</div>}
          {currentRate&&insuranceFee>0&&!currentRate.insuranceMandatory&&<label className="checkout-insurance-choice"><input type="checkbox" checked={useShippingInsurance} onChange={event=>setUseShippingInsurance(event.target.checked)}/><span><strong>{t('Add shipping insurance','Tambahkan asuransi pengiriman')}</strong><small>{t(`Covers ${formatMoney(currentRate.insuranceValue??subtotal,listing.currency)}.`, `Melindungi barang senilai ${formatMoney(currentRate.insuranceValue??subtotal,listing.currency)}.`)}</small></span><b>{formatMoney(insuranceFee,listing.currency)}</b></label>}
          {quoteError&&<div><p className="checkout-error" role="alert">{quoteError}</p><button type="button" className="button secondary" onClick={()=>{setEditingAddress(true);setRates([]);setSelectedRate('')}}>{t('Edit delivery address','Ubah alamat pengiriman')}</button></div>}
        </>}
        {checkoutAvailable&&creditBalance!==null&&creditBalance>0&&creditBalance<paymentBaseTotal&&(
          <label className="checkout-insurance-choice checkout-credits-split-toggle">
            <input type="checkbox" checked={applyCredits} onChange={event=>setApplyCredits(event.target.checked)}/>
            <span>
              <strong>{t('Apply VivrePlay Credits','Gunakan Kredit VivrePlay')}</strong>
              <small>{t(`Use ${formatMoney(creditBalance,listing.currency)} from your balance and pay the remaining ${formatMoney(Math.max(0,paymentBaseTotal-creditBalance),listing.currency)}.`,`Pakai ${formatMoney(creditBalance,listing.currency)} dari saldo Anda dan bayar sisa ${formatMoney(Math.max(0,paymentBaseTotal-creditBalance),listing.currency)}.`)}</small>
            </span>
            <b>−{formatMoney(creditBalance,listing.currency)}</b>
          </label>
        )}
        {checkoutAvailable&&<MarketPaymentMethodPicker locale={locale} options={paymentOptions} amount={applyCredits&&creditBalance?Math.max(0,paymentBaseTotal-creditBalance):paymentBaseTotal} selectedMethod={selectedPaymentMethod} selectedChannel={selectedPaymentChannel} unavailableReason={paymentChannelStatus} onChange={(method,channel)=>{selectedPaymentChoice.current={method,channel};setSelectedPaymentMethod(method);setSelectedPaymentChannel(channel)}}/>}
        {error&&<p className="checkout-error" role="alert">{error}</p>}
        {!checkoutAvailable&&<MarketPaymentPreview amount={subtotal+shippingTotal-shippingDiscount+buyerServiceFee} currency={listing.currency} language={locale}/>}
        {checkoutAvailable&&creditBalance!==null&&creditBalance>=fullCreditsTotal&&currentRate&&!editingAddress&&contactComplete&&(
          <button type="button" className="button" style={{marginBottom:8}} disabled={submitting||quoting} onClick={()=>void startCheckout(true)}>
            {submitting?t('Processing…','Memproses…'):t(`Pay in full with VivrePlay Credits (${formatMoney(fullCreditsTotal,listing.currency)}, ${fullCreditsFeeCalc.effectiveFee===0?'Rp 0 fee':fullCreditsFeeCalc.waiverReason==='pro'?`${proBuyerFeePercent}% Pro fee`:'50% off fee'})`,`Bayar penuh pakai Kredit VivrePlay (${formatMoney(fullCreditsTotal,listing.currency)}, ${fullCreditsFeeCalc.effectiveFee===0?'Rp 0 biaya':fullCreditsFeeCalc.waiverReason==='pro'?`biaya Pro ${proBuyerFeePercent}%`:'diskon 50% biaya'})`)}
          </button>
        )}
        <button type="button" className={creditBalance!==null&&creditBalance>=fullCreditsTotal?'button secondary checkout-pay-button':'button checkout-pay-button'} disabled={!currentRate||editingAddress||submitting||!checkoutAvailable||!selectedPaymentOption||!contactComplete||quoting} onClick={()=>void startCheckout(false)}>{submitting?t('Preparing payment…','Menyiapkan pembayaran…'):checkoutAvailable?t('Continue to payment','Lanjut ke pembayaran'):t('Payment coming soon','Pembayaran segera tersedia')}</button>
      </section>
    </div>
    <Dialog open={promoModalOpen} onOpenChange={setPromoModalOpen}>
      <DialogContent className="market-promo-modal">
        <DialogHeader>
          <DialogTitle>{t('Available promo codes','Kode promo tersedia')}</DialogTitle>
          <DialogDescription>{t('Apply a promo code to discount your buyer service fee or unlock bonus perks.','Terapkan kode promo untuk diskon biaya layanan atau bonus lainnya.')}</DialogDescription>
        </DialogHeader>
        {availablePromos.length?(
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
                      :t(`Up to ${formatMoney(promo.maxBonus,'IDR')} off service fee`,`Diskon biaya layanan hingga ${formatMoney(promo.maxBonus,'IDR')}`)}
                    {promo.minAmount>0?` (min. ${formatMoney(promo.minAmount,'IDR')})`:''}
                  </small>
                </div>
                <button type="button" className="button secondary" onClick={()=>{setPromoCodeInput(promo.code);setPromoModalOpen(false);void applyCheckoutPromo(promo.code)}}>
                  {t('Use','Pakai')}
                </button>
              </div>
            ))}
          </div>
        ):(
          <div className="market-promo-modal-empty">
            <strong>{t('No public promo codes active right now','Belum ada kode promo publik yang aktif saat ini')}</strong>
            <small>{t('You can still enter a partner or referral code manually.','Anda tetap bisa memasukkan kode partner atau referral secara manual.')}</small>
          </div>
        )}
      </DialogContent>
    </Dialog>
  </main>
}
