'use client';

import {useRouteLocale} from '@/components/locale-provider';
import Link from '@/components/ui/localized-link';
import {ConfirmDialog} from '@/components/ui/confirm-dialog';
import {Button} from '@/components/ui/button';
import {SaveListingButton,WishlistButton} from './market-saved';
import {MarketReputation} from './market-reputation';
import {useLocalizedRouter as useRouter} from '@/lib/use-localized-router';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowClockwiseIcon as Renew, ArrowUpIcon, ArrowDownIcon, CheckCircleIcon, ClockIcon, DotsSixVerticalIcon, CheckIcon as Check, FacebookLogoIcon as FacebookLogo, FlagIcon as Flag, GlobeIcon as Globe, InfoIcon as Info, InstagramLogoIcon as InstagramLogo, ListIcon as List, MinusIcon as Minus, PlusIcon as Plus, SealCheckIcon as SealCheck, ShoppingCartIcon as Cart, SquaresFourIcon as Grid, ThreadsLogoIcon as ThreadsLogo, TrashIcon as Trash, TruckIcon as Truck, UploadSimpleIcon as UploadSimple, WarningCircleIcon, XCircleIcon, XIcon as X} from '@phosphor-icons/react';
import {socialDisplayHandle, socialProfileUrl, type PublicSocialConnection} from '@/lib/social-links';
import type {Card} from '@/packages/card-data/catalog';
import {formatMoney,Listing} from '@/packages/domain';
import {MarketGameMark,type MarketGameScope} from './market';
import {CardArt} from './card-art';
import {displayCardName} from './card-name';
import {CardPreviewModal} from './card-preview-modal';
import {ShareButton,type ShareCardItem} from './share';
import {MarketListingSocialStatus} from './market-listing-social-status';
import {MarketAuctionPanel} from './market-auction-panel';
import {MarketTimestamp} from './market-timestamp';
import type {AuctionBidRecord,AuctionSummary,AuctionWatcher} from '@/lib/market/auction';
import {authClient} from '@/lib/auth-client';
import {toast} from 'sonner';
import {getDaysUntilExpiration, isListingExpired} from '@/lib/market/policy';

import {FeedbackLaunchButton} from './feedback-launch';
import {AddEditItemModal} from './vault/modals/add-edit-item-modal';
import {PushNotificationPrompt} from './push-notification-settings';
import {marketListingPath} from '@/lib/market/listing-url';
import {PhoneInput} from '@/components/tcg/phone-input';
import {MapPicker} from '@/components/tcg/map-picker';
import {INDONESIAN_REGIONS,getCities,getDistricts,getSubdistricts} from '@/lib/indonesia-areas';
import {MarketListingBuyerFeeToggle,MarketListingPriceEdit,MarketListingPriceTerms,MarketListingTitleEdit,MarketListingUnitPriceEdit} from '@/components/tcg/market-listing-inline-edit';
import {MarketAddCardsModal} from '@/components/tcg/market-add-cards-modal';
import {VaultSlabCase} from './vault/views/vault-slot-slab-plate';
import type {EnrichedCollectionItem} from './vault/types';
import {Slider} from '@/components/ui/slider';
import {pokemonPublicReference} from '@/lib/pokemon-public-reference';
import {sealedProductById} from '@/lib/market/sealed-products';
import {productConditionLabel,productConditionOptions} from '@/lib/market/product-conditions';
import {generalMarketCategoryLabel,generalMarketConditionLabel,generalMarketConditionOptions} from '@/lib/market/general-products';
function hasTimestampPassed(value: string) {
  return Date.parse(value) <= Date.now();
}

type CourierRate={courier_code:string;courier_service_code:string;courier_name:string;courier_service_name:string;price:number;duration?:string;max_km?:number};
type ShippingArea={id:string;name:string;province:string;city:string;district:string;subdistrict:string;postalCode:string;latitude?:number;longitude?:number;source:'biteship'|'local'};
type DeliveryAddressDraft={recipientName:string;phone:string;addressLine:string;city:string;postalCode:string;areaId:string|null;latitude:number|null;longitude:number|null;label:string;shippingMethods:string[];regions:{province?:string;city?:string;district?:string;subdistrict?:string}};
type DeliveryRegionOption={id:string;name:string;postalCode?:string|null;latitude?:number|null;longitude?:number|null};
type DeliveryRegionLevel='provinces'|'regencies'|'districts'|'villages';
type DeliveryRegionContext={province?:string;city?:string;district?:string};
const normalizeDeliveryRegion=(value:string)=>{const name=value.toLocaleLowerCase('id').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/^(provinsi|province|kota administrasi|kabupaten administrasi|kabupaten|kota|kab\.?|kec\.?|kecamatan)\s+/,'').replace(/[^a-z0-9]+/g,' ').trim();if(name==='dki jakarta'||name==='daerah khusus ibukota jakarta')return'jakarta';if(name==='di yogyakarta'||name==='daerah istimewa yogyakarta')return'yogyakarta';return name};
function localDeliveryRegions(level:DeliveryRegionLevel,context:DeliveryRegionContext={}):DeliveryRegionOption[]{
  const province=INDONESIAN_REGIONS.find(item=>normalizeDeliveryRegion(item.name)===normalizeDeliveryRegion(context.province??''));
  const city=province&&getCities(province.name).find(item=>normalizeDeliveryRegion(item.name)===normalizeDeliveryRegion(context.city??''));
  const district=province&&city&&getDistricts(province.name,city.name).find(item=>normalizeDeliveryRegion(item.name)===normalizeDeliveryRegion(context.district??''));
  if(level==='provinces')return INDONESIAN_REGIONS.map(item=>({id:`local:province:${item.name}`,name:item.name}));
  if(level==='regencies'&&province)return getCities(province.name).map(item=>({id:`local:city:${province.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
  if(level==='districts'&&province&&city)return getDistricts(province.name,city.name).map(item=>({id:`local:district:${province.name}:${city.name}:${item.name}`,name:item.name,latitude:item.latitude,longitude:item.longitude}));
  if(level==='villages'&&province&&city&&district)return getSubdistricts(province.name,city.name,district.name).map(item=>({id:`local:village:${item.name}`,name:item.name,postalCode:item.postalCode,latitude:item.latitude,longitude:item.longitude}));
  return[];
}
async function loadDeliveryRegions(level:DeliveryRegionLevel,parent:string|undefined,context:DeliveryRegionContext):Promise<DeliveryRegionOption[]>{
  if(parent?.startsWith('local:'))return localDeliveryRegions(level,context);
  const params=new URLSearchParams({level});if(parent)params.set('parent',parent);
  try{const response=await fetch(`/api/shipping/regions?${params}`);const payload=await response.json() as {items?:DeliveryRegionOption[]};if(response.ok&&Array.isArray(payload.items)&&payload.items.length)return payload.items}catch{}
  return localDeliveryRegions(level,context);
}
const COURIER_LABELS:Record<string,string>={'jne':'JNE Express','jnt':'J&T Express','sicepat':'SiCepat Ekspres','anteraja':'Anteraja','tiki':'TIKI','pos':'Pos Indonesia','lion':'Lion Parcel','ninja':'Ninja Xpress','wahana':'Wahana Express','grab':'GrabExpress','gojek':'GoSend','grab_instant':'Grab Instant','gojek_instant':'Gojek Instant'};
const INSTANT_COURIERS=new Set(['grab','gojek','grab_instant','gojek_instant']);
const GENERAL_SPEC_LABELS:Record<string,[string,string]>={series:['Series','Seri'],processor:['Processor','Prosesor'],graphics:['Graphics','Grafis'],memory:['Memory','Memori'],storage:['Storage','Penyimpanan'],partType:['Part','Komponen'],compatibility:['Compatibility','Kompatibilitas'],platform:['Platform','Platform'],region:['Region','Wilayah'],format:['Format','Format'],language:['Language','Bahasa'],compatibleWith:['Works with','Kompatibel dengan']};
function marketCardReference(card:Card){
  return /^PK-/i.test(card.code)||/^CT-\d+$/i.test(card.printingCode??'')
    ?pokemonPublicReference({code:card.code,setCode:card.setCode,printingCode:card.printingCode,localCardNumber:card.localCardNumber})
    :card.code;
}

export function ShippingCouriers({couriers,language,maxVisible=2}:{couriers:string[];language:'EN'|'ID';maxVisible?:number}){
  const labels=couriers.map(code=>COURIER_LABELS[code]??code);
  if(!labels.length)return <button type="button" className="market-feed-shipping-availability is-action" onClick={event=>{event.stopPropagation();window.dispatchEvent(new CustomEvent('vivreplay:open-market-delivery',{detail:{editAddress:true}}))}}><Truck size={11}/><span>{language==='ID'?'Atur pengiriman':'Set up delivery'}</span></button>;
  return <span className="market-feed-shipping-availability" title={labels.join(', ')}><Truck size={11}/><span>{`${labels.slice(0,maxVisible).join(', ')}${labels.length>maxVisible?` +${labels.length-maxVisible}`:''}`}</span></span>;
}

export function ShippingOptions({listingId,courierCount=0,couriers=[],items=[]}:{listingId:string;courierCount?:number;couriers?:string[];items?:Array<{printingId:string;quantity:number;unitAmount:number}>}){
  const {data:session}=authClient.useSession();
  const [open,setOpen]=useState(false);
  const [rates,setRates]=useState<CourierRate[]>([]);
  const [startingFee,setStartingFee]=useState<number|null>(null);
  const [loading,setLoading]=useState(false);
  const [quoteState,setQuoteState]=useState<'idle'|'ready'|'needs-address'|'needs-sign-in'|'unavailable'|'error'>('idle');
  const [quoteError,setQuoteError]=useState('');
  const inFlight=useRef(false);
  const quoteRequest=useRef<AbortController|null>(null);
  const autoLoaded=useRef('');
  const [quoteExpiresAt,setQuoteExpiresAt]=useState(0);
  const [language,setLanguage]=useState<'EN'|'ID'>(useRouteLocale());
  const dialogRef=useRef<HTMLDivElement>(null);
  const [addressFormOpen,setAddressFormOpen]=useState(false);
  const [addressLoading,setAddressLoading]=useState(false);
  const [addressSaving,setAddressSaving]=useState(false);
  const [addressError,setAddressError]=useState('');
  const [addressDraft,setAddressDraft]=useState<DeliveryAddressDraft>({recipientName:'',phone:'',addressLine:'',city:'',postalCode:'',areaId:null,latitude:null,longitude:null,label:'Primary origin',shippingMethods:['jnt','jne'],regions:{}});
  const [addressProvinces,setAddressProvinces]=useState<DeliveryRegionOption[]>([]);
  const [addressCities,setAddressCities]=useState<DeliveryRegionOption[]>([]);
  const [addressDistricts,setAddressDistricts]=useState<DeliveryRegionOption[]>([]);
  const [addressVillages,setAddressVillages]=useState<DeliveryRegionOption[]>([]);
  const [addressRegionsLoading,setAddressRegionsLoading]=useState({provinces:false,cities:false,districts:false,villages:false});

  useEffect(()=>{
    const sync=()=>setLanguage(window.localStorage.getItem('vivreplay-locale')==='ID'?'ID':'EN');
    const onLocale=(event:Event)=>setLanguage((event as CustomEvent<'EN'|'ID'>).detail==='ID'?'ID':'EN');
    sync();
    window.addEventListener('vivreplay:locale',onLocale);
    return()=>window.removeEventListener('vivreplay:locale',onLocale);
  },[]);

  const t=(en:string,idStr:string)=>language==='ID'?idStr:en;

  useEffect(()=>{
    const reset=()=>{
      quoteRequest.current?.abort();quoteRequest.current=null;
      inFlight.current=false;autoLoaded.current='';setQuoteExpiresAt(0);
      setRates([]);setStartingFee(null);setLoading(false);setQuoteState('idle');setQuoteError('');
    };
    reset();
    window.addEventListener('vivreplay:shipping-updated',reset);
    return()=>{window.removeEventListener('vivreplay:shipping-updated',reset);quoteRequest.current?.abort();};
  },[listingId,session?.user.id]);

  const loadRates=useCallback(async(cacheOnly=false,silent=false)=>{
    if(inFlight.current)return;
    setQuoteError('');
    if(courierCount===0){setLoading(false);setQuoteState('unavailable');return;}
    inFlight.current=true;
    if(!cacheOnly){setLoading(true);setRates([]);}
    const controller=new AbortController();quoteRequest.current=controller;
    try{
      const res=await fetch('/api/shipping/quotes',{signal:controller.signal,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({listingId,items,cacheOnly})});
      const data=await res.json() as {pricing?:CourierRate[];couriers?:string[];destinationRequired?:boolean;cacheMiss?:boolean;regularExpiresAt?:number;instantExpiresAt?:number;error?:string};
      if(controller.signal.aborted)return;
      if(!res.ok)throw new Error(data.error||t('Live rates could not be loaded.','Tarif pengiriman belum dapat dimuat.'));
      if(data.cacheMiss)return;
      const expiries=[data.regularExpiresAt,data.instantExpiresAt].filter((value):value is number=>typeof value==='number'&&value>Date.now());
      setQuoteExpiresAt(expiries.length?Math.min(...expiries):Date.now()+60_000);
      if(data.destinationRequired){setRates([]);setStartingFee(null);setQuoteState('needs-address');return;}
      if(Array.isArray(data.pricing)&&data.pricing.length>0){
        const priced=data.pricing.filter(rate=>Number.isFinite(rate.price)&&rate.price>=0);
        setRates(priced);
        const prices=priced.map(rate=>rate.price);
        setStartingFee(prices.length?Math.min(...prices):null);
        setQuoteState(prices.length?'ready':'unavailable');
      }
      else{setRates([]);setStartingFee(null);setQuoteState('unavailable');}
    }catch(error){if(controller.signal.aborted||cacheOnly)return;setQuoteState('error');setQuoteError(error instanceof Error?error.message:t('Live rates could not be loaded.','Tarif pengiriman belum dapat dimuat.'));if(!cacheOnly&&!silent)toast.error(error instanceof Error?error.message:t('Live rates could not be loaded.','Tarif pengiriman belum dapat dimuat.'));}
    finally{if(quoteRequest.current===controller){inFlight.current=false;setLoading(false);quoteRequest.current=null;}}
  },[courierCount,listingId,language,items]);
  const openDialog=async()=>{setOpen(true);if(!session?.user.id){setLoading(false);setQuoteState('needs-sign-in');return;}if(rates.length&&quoteExpiresAt>Date.now()){setLoading(false);return;}setLoading(true);await loadRates()};

  useEffect(()=>{
    const key=`${session?.user.id??''}:${listingId}:${courierCount}`;
    if(session?.user.id&&autoLoaded.current!==key){autoLoaded.current=key;void loadRates(false,true);}
  },[session?.user.id,listingId,courierCount,loadRates]);

  useEffect(()=>{
    if(!open)return;
    const handler=(e:MouseEvent)=>{if(dialogRef.current&&!dialogRef.current.contains(e.target as Node))setOpen(false);};
    document.addEventListener('mousedown',handler,true);
    return()=>document.removeEventListener('mousedown',handler,true);
  },[open]);

  useEffect(()=>{
    if(!open)return;
    const handler=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
    document.addEventListener('keydown',handler);
    return()=>document.removeEventListener('keydown',handler);
  },[open]);

  const activeRates=rates;

  useEffect(()=>{
    if(!addressFormOpen)return;
    let active=true;setAddressRegionsLoading(current=>({...current,provinces:true}));
    void loadDeliveryRegions('provinces',undefined,{}).then(options=>{if(active)setAddressProvinces(options)}).finally(()=>{if(active)setAddressRegionsLoading(current=>({...current,provinces:false}))});
    return()=>{active=false};
  },[addressFormOpen]);
  useEffect(()=>{
    if(!addressFormOpen)return;
    const provinceName=addressDraft.regions.province??'';
    if(!provinceName){setAddressCities([]);return}
    let active=true;setAddressRegionsLoading(current=>({...current,cities:true}));
    const province=addressProvinces.find(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(provinceName));
    void loadDeliveryRegions('regencies',province?.id??`local:province:${provinceName}`,{province:provinceName}).then(options=>{if(active)setAddressCities(options)}).finally(()=>{if(active)setAddressRegionsLoading(current=>({...current,cities:false}))});
    return()=>{active=false};
  },[addressFormOpen,addressDraft.regions.province,addressProvinces]);
  useEffect(()=>{
    if(!addressFormOpen)return;
    const {province:provinceName,city:cityName}=addressDraft.regions;
    if(!provinceName||!cityName){setAddressDistricts([]);return}
    let active=true;setAddressRegionsLoading(current=>({...current,districts:true}));
    const province=addressProvinces.find(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(provinceName));
    const city=addressCities.find(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(cityName));
    void loadDeliveryRegions('districts',city?.id??`local:city:${cityName}`,{province:provinceName,city:cityName}).then(options=>{if(active)setAddressDistricts(options)}).finally(()=>{if(active)setAddressRegionsLoading(current=>({...current,districts:false}))});
    return()=>{active=false};
  },[addressFormOpen,addressDraft.regions.province,addressDraft.regions.city,addressProvinces,addressCities]);
  useEffect(()=>{
    if(!addressFormOpen)return;
    const {province:provinceName,city:cityName,district:districtName}=addressDraft.regions;
    if(!provinceName||!cityName||!districtName){setAddressVillages([]);return}
    let active=true;setAddressRegionsLoading(current=>({...current,villages:true}));
    const district=addressDistricts.find(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(districtName));
    void loadDeliveryRegions('villages',district?.id??`local:district:${districtName}`,{province:provinceName,city:cityName,district:districtName}).then(options=>{if(active)setAddressVillages(options)}).finally(()=>{if(active)setAddressRegionsLoading(current=>({...current,villages:false}))});
    return()=>{active=false};
  },[addressFormOpen,addressDraft.regions.province,addressDraft.regions.city,addressDraft.regions.district,addressDistricts]);

  const openAddressForm=async()=>{
    setAddressFormOpen(true);setQuoteState('needs-address');setQuoteError('');setAddressError('');setAddressLoading(true);
    try{
      const response=await fetch('/api/shipping/origin',{cache:'no-store'});
      if(!response.ok)throw new Error('');
      const payload=await response.json() as {origin?:(Partial<DeliveryAddressDraft>&{regionNames?:DeliveryAddressDraft['regions']})|null};
      const origin=payload.origin;
      if(origin)setAddressDraft(current=>{const savedRegions=origin.regionNames??origin.regions??{};const city=savedRegions.city||origin.city||'';const inferredProvince=savedRegions.province||INDONESIAN_REGIONS.find(province=>getCities(province.name).some(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(city)))?.name||'';const regions={...savedRegions,province:inferredProvince,city};return{...current,recipientName:origin.recipientName||session?.user.name||current.recipientName,phone:origin.phone||current.phone,addressLine:origin.addressLine||'',city,postalCode:origin.postalCode||'',areaId:origin.areaId||null,latitude:typeof origin.latitude==='number'?origin.latitude:null,longitude:typeof origin.longitude==='number'?origin.longitude:null,label:origin.label||current.label,shippingMethods:origin.shippingMethods??current.shippingMethods,regions}});
      else setAddressDraft(current=>({...current,recipientName:session?.user.name||current.recipientName}));
    }catch{/* The form can still be completed without a saved address. */}
    finally{setAddressLoading(false)}
  };

  const saveDeliveryAddress=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setAddressSaving(true);setAddressError('');
    try{
      const response=await fetch('/api/shipping/origin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...addressDraft,regions:{...addressDraft.regions,city:addressDraft.city}})});
      const payload=await response.json() as {error?:string};
      if(!response.ok)throw new Error(payload.error||t('Address could not be saved.','Alamat gagal disimpan.'));
      setAddressFormOpen(false);window.dispatchEvent(new Event('vivreplay:shipping-updated'));
      await loadRates();
    }catch(error){setAddressError(error instanceof Error?error.message:t('Address could not be saved.','Alamat gagal disimpan.'))}
    finally{setAddressSaving(false)}
  };

  const quoteErrorMessage=language==='ID'&&/postal code.*delivery area|delivery area.*postal code/i.test(quoteError)
    ?'Kode pos belum cocok dengan wilayah pengiriman. Cari kecamatan atau kelurahan, lalu pilih hasil yang benar.'
    :quoteError||t('Rates could not load. Check your delivery address.','Ongkir gagal dimuat. Periksa alamat pengiriman Anda.');

  const modal=open?(
    <div className="shipping-options-backdrop" role="presentation" onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)setOpen(false);}}>
      <div className={`shipping-options-dialog${addressFormOpen?' has-address-form':''}`} ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('Shipping Options','Opsi Pengiriman')} onClick={e=>e.stopPropagation()}>
        <header className="shipping-options-header">
          <strong>{t('Shipping Options','Opsi Pengiriman')}</strong>
          <button type="button" className="shipping-options-close" onClick={e=>{e.preventDefault();e.stopPropagation();setOpen(false);}} aria-label={t('Close','Tutup')}><X size={15}/></button>
        </header>
        <div className="shipping-options-body">
          {!loading&&activeRates.length===0&&couriers.length>0&&<p className="shipping-options-enabled"><ShippingCouriers couriers={couriers} language={language} maxVisible={couriers.length}/></p>}
          {loading&&<div className="shipping-options-skeleton" role="status" aria-label={t('Loading shipping options','Memuat opsi pengiriman')}>{Array.from({length:4},(_,index)=><div key={index}><span><i/><i/></span><i/></div>)}</div>}
          {!loading&&activeRates.length>0&&(
            <ul className="shipping-options-list">
              {activeRates.map(rate=>(
                <li key={`${rate.courier_code}:${rate.courier_service_code}`} className="shipping-options-item">
                  <span className="shipping-options-courier">
                    <strong>{COURIER_LABELS[rate.courier_code]||rate.courier_name}</strong>
                    <small>{rate.courier_service_name}{rate.duration?` - ${rate.duration}`:''}</small>
                  </span>
                  <div className="shipping-options-meta">
                    {INSTANT_COURIERS.has(rate.courier_code)&&rate.max_km!=null&&(
                      <span className="shipping-options-constraint">{t('max','maks')} {rate.max_km} km</span>
                    )}
                    {rate.price>=0&&(
                      <span className="shipping-options-rate-price">{formatMoney(rate.price,'IDR')}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!loading&&activeRates.length===0&&!(quoteState==='needs-address'&&addressFormOpen)&&<div className="shipping-options-empty">
            <p>{quoteState==='needs-sign-in'?t('Sign in to check delivery fees for this listing.','Masuk untuk melihat ongkir listing ini.'):quoteState==='needs-address'?t('Add a delivery address to see rates for this listing.', 'Tambahkan alamat pengiriman untuk melihat ongkir listing ini.'):quoteState==='error'?quoteErrorMessage:courierCount>0?t('No live rates are available for this address. Check your delivery area and saved address.', 'Tarif tidak tersedia untuk alamat ini. Periksa wilayah dan alamat pengiriman Anda.'):t('The seller has not set up shipping yet.','Penjual belum mengatur pengiriman.')}</p>
            {quoteState==='needs-sign-in'&&<button type="button" className="shipping-options-address-btn" onClick={()=>window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}))}>{t('Sign in','Masuk')}</button>}
            {quoteState==='needs-address'&&!addressFormOpen&&<button type="button" className="shipping-options-address-btn" onClick={()=>{setOpen(false);window.dispatchEvent(new CustomEvent('vivreplay:open-market-delivery',{detail:{editAddress:true}}))}}>{t('Add delivery address','Tambahkan alamat pengiriman')}</button>}
            {(quoteState==='error'||quoteState==='unavailable')&&session?.user.id&&<button type="button" className="shipping-options-address-btn" onClick={()=>{setOpen(false);window.dispatchEvent(new CustomEvent('vivreplay:open-market-delivery',{detail:{editAddress:true}}))}}>{t('Edit delivery address','Ubah alamat pengiriman')}</button>}
            {quoteState==='error'&&courierCount>0&&!/postal code|delivery area/i.test(quoteError)&&<button type="button" className="shipping-options-retry" onClick={()=>void loadRates()}>{t('Check again','Cek lagi')}</button>}
          </div>}
          {quoteState==='needs-address'&&addressFormOpen&&<form className="shipping-options-address-form" onSubmit={saveDeliveryAddress}>
            <div className="shipping-options-address-heading"><strong>{t('Delivery address','Alamat pengiriman')}</strong><button type="button" onClick={()=>setAddressFormOpen(false)}>{t('Cancel','Batal')}</button></div>
            {addressLoading?<div className="shipping-options-address-loading" role="status">{t('Loading saved address…','Memuat alamat tersimpan…')}</div>:<>
              <div className="shipping-address-fields">
                <label>{t('Recipient name','Nama penerima')}<input required minLength={2} maxLength={100} autoComplete="name" value={addressDraft.recipientName} onChange={event=>setAddressDraft(current=>({...current,recipientName:event.target.value}))}/></label>
                <PhoneInput required label={t('Phone number','Nomor telepon')} autoComplete="tel" value={addressDraft.phone} onChange={phone=>setAddressDraft(current=>({...current,phone}))} locale={language}/>
                <label className="shipping-address-wide">{t('Street address / Building / Landmark','Alamat jalan / Gedung / Patokan')}<input required minLength={5} maxLength={260} autoComplete="street-address" value={addressDraft.addressLine} onChange={event=>setAddressDraft(current=>({...current,addressLine:event.target.value}))}/></label>
                <div className="shipping-cascading-grid shipping-address-wide">
                  <label>{t('Province','Provinsi')}<select required value={addressDraft.regions.province??''} onChange={event=>{const province=event.target.value;setAddressDraft(current=>({...current,city:'',areaId:null,postalCode:'',latitude:null,longitude:null,regions:{province,city:'',district:'',subdistrict:''}}))}}><option value="">{addressRegionsLoading.provinces?t('Loading provinces…','Memuat provinsi…'):t('Select province','Pilih provinsi')}</option>{addressProvinces.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}{addressDraft.regions.province&&!addressProvinces.some(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(addressDraft.regions.province??''))&&<option value={addressDraft.regions.province}>{addressDraft.regions.province}</option>}</select></label>
                  <label>{t('City / Regency','Kota / Kabupaten')}<select required disabled={!addressDraft.regions.province||addressRegionsLoading.cities} value={addressDraft.regions.city??''} onChange={event=>{const city=addressCities.find(option=>option.name===event.target.value);setAddressDraft(current=>({...current,city:event.target.value,areaId:null,postalCode:'',latitude:city?.latitude??null,longitude:city?.longitude??null,regions:{...current.regions,city:event.target.value,district:'',subdistrict:''}}))}}><option value="">{addressRegionsLoading.cities?t('Loading cities…','Memuat kota…'):t('Select city / regency','Pilih kota / kabupaten')}</option>{addressCities.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}{addressDraft.regions.city&&!addressCities.some(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(addressDraft.regions.city??''))&&<option value={addressDraft.regions.city}>{addressDraft.regions.city}</option>}</select></label>
                  <label>{t('District','Kecamatan')}<select required disabled={!addressDraft.regions.city||addressRegionsLoading.districts} value={addressDraft.regions.district??''} onChange={event=>{const district=addressDistricts.find(option=>option.name===event.target.value);setAddressDraft(current=>({...current,areaId:null,postalCode:'',latitude:district?.latitude??current.latitude,longitude:district?.longitude??current.longitude,regions:{...current.regions,district:event.target.value,subdistrict:''}}))}}><option value="">{addressRegionsLoading.districts?t('Loading districts…','Memuat kecamatan…'):t('Select district','Pilih kecamatan')}</option>{addressDistricts.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}{addressDraft.regions.district&&!addressDistricts.some(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(addressDraft.regions.district??''))&&<option value={addressDraft.regions.district}>{addressDraft.regions.district}</option>}</select></label>
                  <label>{t('Village / Sub-district','Kelurahan / Desa')}<select required disabled={!addressDraft.regions.district||addressRegionsLoading.villages} value={addressDraft.regions.subdistrict??''} onChange={event=>{const village=addressVillages.find(option=>option.name===event.target.value);setAddressDraft(current=>({...current,areaId:null,postalCode:village?.postalCode?String(village.postalCode):'',latitude:village?.latitude??null,longitude:village?.longitude??null,regions:{...current.regions,subdistrict:event.target.value}}))}}><option value="">{addressRegionsLoading.villages?t('Loading villages…','Memuat kelurahan…'):t('Select village / sub-district','Pilih kelurahan / desa')}</option>{addressVillages.map(option=><option key={option.id} value={option.name}>{option.name}{option.postalCode?` (${option.postalCode})`:''}</option>)}{addressDraft.regions.subdistrict&&!addressVillages.some(option=>normalizeDeliveryRegion(option.name)===normalizeDeliveryRegion(addressDraft.regions.subdistrict??''))&&<option value={addressDraft.regions.subdistrict}>{addressDraft.regions.subdistrict}</option>}</select></label>
                </div>
                <label className="shipping-address-wide">{t('Postal code','Kode pos')}<input required={!addressDraft.areaId} inputMode="numeric" autoComplete="postal-code" maxLength={5} pattern="[0-9]{5}" value={addressDraft.postalCode} onChange={event=>setAddressDraft(current=>({...current,areaId:null,postalCode:event.target.value.replace(/\D/g,'').slice(0,5)}))}/></label>
              </div>
              {addressError&&<p className="shipping-options-address-error" role="alert">{addressError}</p>}
              <MapPicker latitude={addressDraft.latitude} longitude={addressDraft.longitude} onChange={coords=>setAddressDraft(current=>({...current,latitude:coords.lat,longitude:coords.lng}))} language={language} purpose="delivery" cityHint={[addressDraft.regions.subdistrict,addressDraft.regions.district,addressDraft.city].filter(Boolean).join(', ')||undefined}/>
              <button type="submit" className="shipping-options-address-submit" disabled={addressSaving}>{addressSaving?t('Saving…','Menyimpan…'):t('Save and check rates','Simpan dan lihat ongkir')}</button>
            </>}
          </form>}
        </div>
        <footer className="shipping-options-footer">
          {startingFee!=null&&<p>{t('Rates use your saved delivery address. The final fee is confirmed at checkout.','Tarif memakai alamat pengiriman tersimpan. Ongkir final terlihat saat checkout.')}</p>}
          {activeRates.length>0&&(()=>{
            const missingCouriers=couriers.filter(code=>!activeRates.some(rate=>rate.courier_code===code));
            if(!missingCouriers.length)return null;
            const names=missingCouriers.map(code=>COURIER_LABELS[code]||code).join(', ');
            return <p>{language==='ID'?`${names} tidak tersedia untuk rute ini.`:`${names} ${missingCouriers.length===1?'is':'are'} not available for this route.`}</p>;
          })()}
        </footer>
      </div>
    </div>
  ):null;


  return(
    <div className="shipping-options-fact">
      <dt><Truck size={11}/>{t('Shipping','Pengiriman')}</dt>
      <dd>
        <button type="button" className="shipping-options-trigger" aria-busy={loading} onClick={courierCount===0?()=>window.dispatchEvent(new CustomEvent('vivreplay:open-market-delivery',{detail:{editAddress:true}})):openDialog} aria-haspopup={courierCount>0?'dialog':undefined} aria-expanded={courierCount>0?open:undefined}>
          {loading?t('Loading rates…','Memuat ongkir…'):startingFee!=null?`${t('Delivery from','Ongkir mulai')} ${formatMoney(startingFee,'IDR')}`:courierCount>0?t('Check delivery fees','Cek ongkir'):t('Set up delivery','Atur pengiriman')}
        </button>
        {modal}
      </dd>
    </div>
  );
}

function WantedListingShippingOptions({listingId,destinationCity,items,language,previewOnly=false}:{listingId:string;destinationCity:string;items:Array<{printingId:string;quantity:number;unitAmount:number}>;language:'EN'|'ID';previewOnly?:boolean}){
  const {data:session}=authClient.useSession();
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState(destinationCity);
  const [areas,setAreas]=useState<ShippingArea[]>([]);
  const [loadingAreas,setLoadingAreas]=useState(false);
  const [loadingRates,setLoadingRates]=useState(false);
  const [rates,setRates]=useState<CourierRate[]>([]);
  const [destination,setDestination]=useState('');
  const [error,setError]=useState('');
  const [selectedArea,setSelectedArea]=useState(false);
  const dialogRef=useRef<HTMLDivElement>(null);
  const t=(en:string,id:string)=>language==='ID'?id:en;

  useEffect(()=>{
    if(!open||!session?.user.id||selectedArea||query.trim().length<2)return;
    let active=true;
    const timer=window.setTimeout(async()=>{
      setLoadingAreas(true);
      try{
        const response=await fetch(`/api/shipping/areas?query=${encodeURIComponent(query.trim())}`);
        const payload=await response.json() as {areas?:ShippingArea[]};
        if(active)setAreas((payload.areas??[]).slice(0,8));
      }catch{if(active)setAreas([])}finally{if(active)setLoadingAreas(false)}
    },300);
    return()=>{active=false;window.clearTimeout(timer)};
  },[open,query,selectedArea,session?.user.id]);

  useEffect(()=>{
    if(!open)return;
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false)};
    document.addEventListener('keydown',close);
    return()=>document.removeEventListener('keydown',close);
  },[open]);

  const chooseArea=async(area:ShippingArea)=>{
    setQuery([area.subdistrict,area.district,area.city].filter(Boolean).join(', '));
    setDestination([area.city,area.province].filter(Boolean).join(', '));
    setSelectedArea(true);
    setAreas([]);setError('');setRates([]);setLoadingRates(true);
    try{
      const response=await fetch('/api/shipping/quotes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({listingId,items,destinationAreaId:area.source==='biteship'?area.id:'',destinationPostalCode:area.postalCode,estimateForWantedListing:true})});
      const payload=await response.json() as {pricing?:CourierRate[];error?:string};
      if(!response.ok)throw new Error(payload.error||t('Delivery fees could not load. Check your shipping details.','Ongkir belum dapat dimuat. Periksa detail pengiriman Anda.'));
      setRates(payload.pricing??[]);
      if(!payload.pricing?.length)setError(t('No delivery services are available for this area. Choose another district.','Layanan pengiriman tidak tersedia untuk wilayah ini. Pilih kecamatan lain.'));
    }catch(reason){setError(reason instanceof Error?reason.message:t('Delivery fees could not load. Check your shipping details.','Ongkir belum dapat dimuat. Periksa detail pengiriman Anda.'))}
    finally{setLoadingRates(false)}
  };

  const searchAgain=()=>{setSelectedArea(false);setDestination('');setRates([]);setError('');setAreas([])};
  const needsShippingSetup=/add a shipping address|choose a courier|valid 5-digit pickup postal code/i.test(error);

  return <div className="market-wanted-shipping-options">
    <button type="button" className="shipping-options-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={()=>{setQuery(destinationCity);setSelectedArea(false);setOpen(true)}}>{t('Check delivery fees','Cek ongkir')}</button>
    {open&&<div className="shipping-options-backdrop" role="presentation" onClick={event=>{if(event.target===event.currentTarget)setOpen(false)}}>
      <div className="shipping-options-dialog market-wanted-shipping-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('Delivery fees','Ongkir')} onClick={event=>event.stopPropagation()}>
        <header className="shipping-options-header"><strong>{t('Delivery fees','Ongkir')}</strong><button type="button" className="shipping-options-close" onClick={()=>setOpen(false)} aria-label={t('Close','Tutup')}><X size={15}/></button></header>
        <div className="market-wanted-shipping-body">
          {previewOnly?<div className="shipping-options-empty"><p>{t('Sellers can check delivery fees after choosing a district.','Penjual dapat melihat ongkir setelah memilih kecamatan.')}</p></div>:!session?.user.id?<div className="shipping-options-empty"><p>{t('Sign in to see delivery fees from your address to the buyer.','Masuk untuk melihat ongkir dari alamat Anda ke pembeli.')}</p><Link className="shipping-options-address-btn" href="/sign-in">{t('Sign in','Masuk')}</Link></div>:<>
            <p className="market-wanted-shipping-route">{t('From your saved shipping address to','Dari alamat pengiriman Anda ke')} <strong>{destination||destinationCity}</strong></p>
            <label className="market-wanted-shipping-search">{t('Choose the buyer’s district','Pilih kecamatan pembeli')}<input value={query} onChange={event=>{setQuery(event.target.value);setAreas([]);setSelectedArea(false);setDestination('');setRates([]);setError('')}} placeholder={t('Search district or village','Cari kecamatan atau kelurahan')} autoComplete="off"/></label>
            {loadingAreas&&<small className="market-wanted-shipping-state" role="status">{t('Searching delivery areas…','Mencari wilayah pengiriman…')}</small>}
            {!loadingAreas&&!selectedArea&&query.trim().length>=2&&areas.length===0&&<small className="market-wanted-shipping-state">{t('No matching areas. Try a district or village name.','Wilayah tidak ditemukan. Coba nama kecamatan atau kelurahan.')}</small>}
            {areas.length>0&&!selectedArea&&<div className="shipping-options-area-results" role="listbox" aria-label={t('Delivery areas','Wilayah pengiriman')}>{areas.map(area=><button type="button" role="option" key={`${area.source}:${area.id}`} onClick={()=>void chooseArea(area)}><strong>{[area.subdistrict,area.district].filter(Boolean).join(', ')||area.name}</strong><small>{[area.city,area.province,area.postalCode].filter(Boolean).join(' / ')}</small></button>)}</div>}
            {loadingRates&&<div className="shipping-options-loading" role="status">{t('Loading delivery fees…','Memuat ongkir…')}</div>}
            {error&&<div className="market-wanted-shipping-error" role="alert"><p>{error}</p>{needsShippingSetup?<Link className="shipping-options-address-btn" href="/profile?tab=shipping">{t('Set up shipping','Atur pengiriman')}</Link>:<button type="button" className="shipping-options-address-btn" onClick={searchAgain}>{t('Choose another area','Pilih wilayah lain')}</button>}</div>}
            {!loadingRates&&rates.length>0&&<ul className="shipping-options-list">{rates.map(rate=><li className="shipping-options-item" key={`${rate.courier_code}:${rate.courier_service_code}`}><span className="shipping-options-courier"><strong>{COURIER_LABELS[rate.courier_code]??rate.courier_name}</strong><small>{rate.courier_service_name}{rate.duration?` - ${rate.duration}`:''}</small></span><span className="shipping-options-rate-price">{formatMoney(rate.price,'IDR')}</span></li>)}</ul>}
          </>}
        </div>
      </div>
    </div>}
  </div>;
}

export type MarketListingCard={
  id:string;
  instanceId?:string;
  card:Card;
  quantity:number;
  availableQuantity?:number;
  heldQuantity?:number;
  sold?:boolean;
  salePending?:boolean;
  soldQuantity?:number;
  condition:string;
  productType?:'RAW'|'GRADED'|'SEALED'|'GENERAL';
  sealedProductId?:string;
  generalProduct?:{category:string;brand?:string;model?:string;attributes?:Record<string,string>};
  parcel?:{weight:number;length:number;width:number;height:number};
  photoUrls?:string[];
  notes?:string;
  gradingCompany?:string;
  grade?:string;
  certification?:string;
  slabLabelStyle?:'clear'|'standard';
  unitAmount:number;
  language:string;
};

/** Share-image cards for a listing; slabs keep their Vault label style so EGS Clear stays Clear. */
function marketShareCards(items:MarketListingCard[]):ShareCardItem[]{
  return items.map(item=>{
    const graded=item.productType==='GRADED';
    const printingCode=item.card.printingCode??item.card.code??'';
    return {
      card:item.card,
      printingId:item.id,
      quantity:item.quantity,
      condition:graded?`${item.gradingCompany} ${item.grade}`:item.condition,
      unitAmount:item.unitAmount,
      productType:graded?'GRADED':'RAW',
      gradingCompany:item.gradingCompany,
      grade:item.grade,
      certification:item.certification,
      photoUrls:item.photoUrls,
      ...(graded?{slabLabel:{
        setCode:item.card.setCode,
        language:item.language||item.card.language,
        number:printingCode.match(/(\d+[A-Z]?)$/i)?.[1]??printingCode,
        rarity:item.card.rarity,
        labelStyle:item.slabLabelStyle??'standard',
      }}:{}),
    };
  });
}

function ListingItemArt({item,priority=false}:{item:MarketListingCard;priority?:boolean}){
  const photo=item.photoUrls?.[0];
  if(item.productType==='GRADED'){
    const gameSlug=/^PK-/i.test(item.card.code)?'pokemon':'one-piece';
    const slabItem={id:item.instanceId??item.id,printingId:item.id,type:'GRADED',quantity:item.quantity,condition:item.condition,provider:item.gradingCompany??null,grade:item.grade??null,certification:item.certification??null,subgrades:item.slabLabelStyle?{__labelStyle:item.slabLabelStyle}:null,visibility:'private',acquisitionAmount:0,currency:'IDR',language:item.language,variant:item.card.variant,printingCode:item.card.printingCode,setCode:item.card.setCode,rarity:item.card.rarity,card:{...item.card,gameSlug}} as EnrichedCollectionItem;
    return <VaultSlabCase item={slabItem} className="market-listing-slab-case">{photo?<img className="market-sealed-listing-photo market-item-real-photo" src={photo} alt={item.card.name} loading={priority?'eager':'lazy'}/>:<CardArt card={item.card} priority={priority}/>}</VaultSlabCase>;
  }
  return photo?<img className="market-sealed-listing-photo market-item-real-photo" src={photo} alt={item.card.name} loading={priority?'eager':'lazy'}/>:<CardArt card={item.card} priority={priority}/>;
}

type ActiveListingOffer={
  id:string;
  actorId:string;
  viewerIsActor:boolean;
  items:Array<{printingId:string;quantity:number;unitAmount?:number}>;
  amount:number;
  currency:string;
  expiresAt:string|null;
};

export function ListingArtRotator({items, badge}:{items:MarketListingCard[]; badge?:ReactNode}){
  const [activeIndex,setActiveIndex]=useState(0);
  useEffect(()=>{
    if(items.length<2)return;
    const timer=window.setInterval(()=>setActiveIndex(index=>(index+1)%items.length),3600);
    return()=>window.clearInterval(timer);
  },[items.length]);
  const active=items[activeIndex]??items[0];
  if(!active)return null;
  // available and held are two views of the same listed copies. Clamp their sum
  // to the listing's actual quantity so stale/overlapping reservations cannot
  // make a single copy render as a stack.
  const cardCount=items.reduce((total,item)=>total+(item.sold?0:Math.min(Math.max(0,item.quantity),Math.max(0,(item.availableQuantity??item.quantity)+(item.heldQuantity??0)))),0);
  const visibleStackCount=Math.min(3,Math.max(1,cardCount));
  const underlays=active.photoUrls&&active.photoUrls.length>1
    ? Array.from({length:Math.min(visibleStackCount-1,active.photoUrls.length-1)},(_,index)=>({...active,photoUrls:[active.photoUrls![index+1]]}))
    : Array.from({length:visibleStackCount-1},(_,index)=>items[(activeIndex+index+1)%items.length]??active);

  return <div className={`viewer-art-stack market-listing-art-rotator ${visibleStackCount===1?'is-single':''}`} data-card-count={cardCount} aria-label={`Featured card: ${active.card.name}; ${cardCount} ${cardCount===1?'card':'cards'} in this listing`}>
    {underlays.map((item,index)=><div key={`${item.id}-${index}`} className={`viewer-art-underlay viewer-art-underlay-${index}`} aria-hidden="true"><ListingItemArt item={item}/></div>)}
    <div className="viewer-art-current market-listing-art-current" key={active.id}><ListingItemArt item={active} priority/></div>
    {badge}
  </div>;
}

export function MarketListingItems({items,currency,listingType,listingId,listingTitle,listingInfo,negotiable=true,readOnly=false,previewOnly=false,canEditPrices=false,canManageListing=false,reordering=false,onItemsAdded,onPriceSaved,onReorder}:{items:MarketListingCard[];currency:string;listingType:'WTS'|'WTB';listingId:string;listingTitle?:string;listingInfo?:{seller?:string;city?:string;expiresAt?:string};listingAmount?:string;negotiable?:boolean;readOnly?:boolean;previewOnly?:boolean;canEditPrices?:boolean;canManageListing?:boolean;reordering?:boolean;onItemsAdded?:(cards:MarketListingCard[])=>void;onPriceSaved?:(index:number,unitAmount:number)=>void;onReorder?:(cards:MarketListingCard[])=>void;}){
  const router=useRouter();
  const availableFor=(item:MarketListingCard)=>readOnly?item.quantity:(item.availableQuantity??item.quantity);
  const singleCopyListing=items.length===1&&availableFor(items[0])===1;
  const [selected,setSelected]=useState<Record<string,number>>(()=>singleCopyListing?{[items[0].id]:1}:{});
  const [cardsView,setCardsView]=useState<'grid'|'list'>('grid');
  const [draggingIndex,setDraggingIndex]=useState<number|null>(null);
  const [customPrices,setCustomPrices]=useState<Record<string,number>>({});
  const [sealedOfferCondition,setSealedOfferCondition]=useState('SEALED');
  const [sealedOfferNotes,setSealedOfferNotes]=useState('');
  const [sealedOfferPhotos,setSealedOfferPhotos]=useState<string[]>([]);
  const [sealedOfferParcel,setSealedOfferParcel]=useState({weight:'',length:'',width:'',height:''});
  const [sealedPhotoBusy,setSealedPhotoBusy]=useState(false);
  const [preview,setPreview]=useState<Card>();
  const [previewPrintingId,setPreviewPrintingId]=useState<string>();
  const [vaultTarget,setVaultTarget]=useState<MarketListingCard|null>(null);
  const [addCardsOpen,setAddCardsOpen]=useState(false);
  const {data:session,isPending:sessionPending}=authClient.useSession();
  const [submitting,setSubmitting]=useState(false); const [activeOffer,setActiveOffer]=useState<ActiveListingOffer|null>(null);
  const [offerJustSent,setOfferJustSent]=useState(false);
  const [offerCheckComplete,setOfferCheckComplete]=useState(false);
  const [language,setLanguage]=useState<'EN'|'ID'>(useRouteLocale());
  const [cartQuantities,setCartQuantities]=useState<Record<string,number>>({});
  const [removingItemIndex,setRemovingItemIndex]=useState<number|null>(null);
  const [confirmRemoveItem,setConfirmRemoveItem]=useState<{item:MarketListingCard;index:number}|null>(null);

  useEffect(()=>{
    const sync=()=>{
      try{
        const cart=JSON.parse(window.localStorage.getItem('vivreplay-market-cart-v1')||'null') as {lines?:Array<{listingId:string;items?:Array<{printingId:string;quantity:number}>}>}|null;
        const line=cart?.lines?.find(entry=>entry.listingId===listingId);
        setCartQuantities(Object.fromEntries((line?.items??[]).map(item=>[item.printingId,item.quantity])));
      }catch{setCartQuantities({})}
    };
    sync();window.addEventListener('vivreplay:market-cart-updated',sync);window.addEventListener('storage',sync);
    return()=>{window.removeEventListener('vivreplay:market-cart-updated',sync);window.removeEventListener('storage',sync)};
  },[listingId]);

  useEffect(()=>{
    if(!singleCopyListing)return;
    const onlyItem=items[0];
    setSelected(current=>current[onlyItem.id]===1?current:{[onlyItem.id]:1});
  },[singleCopyListing,items[0]?.id]);

  useEffect(()=>{
    const sync=()=>setLanguage(window.localStorage.getItem('vivreplay-locale')==='ID'?'ID':'EN');
    const onLocale=(event:Event)=>setLanguage((event as CustomEvent<'EN'|'ID'>).detail==='ID'?'ID':'EN');
    sync();
    window.addEventListener('vivreplay:locale',onLocale);
    return()=>window.removeEventListener('vivreplay:locale',onLocale);
  },[]);

  const t=(en:string,idStr:string)=>language==='ID'?idStr:en;
  const restoreActiveOffer=useCallback((offer:ActiveListingOffer)=>{
    const offerItems=offer.items.filter(item=>items.some(listingItem=>listingItem.id===item.printingId)&&Number.isInteger(item.quantity)&&item.quantity>0);
    if(!offerItems.length)return false;
    setSelected(Object.fromEntries(offerItems.map(item=>[item.printingId,Math.min(item.quantity,items.find(listingItem=>listingItem.id===item.printingId)?.quantity??item.quantity)])));
    setCustomPrices(Object.fromEntries(offerItems.filter(item=>Number.isSafeInteger(item.unitAmount)&&Number(item.unitAmount)>0).map(item=>[item.printingId,Number(item.unitAmount)])));
    setActiveOffer({...offer,items:offerItems});
    return true;
  },[items]);

  const selectedCount=useMemo(()=>Object.values(selected).reduce((total,amount)=>total+amount,0),[selected]);
  const sealedOfferReady=sealedOfferPhotos.length>0&&Object.values(sealedOfferParcel).every(value=>Number(value)>0);
  const selectionInCart=selectedCount>0&&items.every(item=>{const quantity=selected[item.id]??0;return quantity===0||(cartQuantities[item.id]??0)>=quantity});
  const publicListingTotal=useMemo(()=>items.reduce((total,item)=>total+availableFor(item)*item.unitAmount,0),[items,readOnly]);
  const originalTotal=useMemo(()=>items.reduce((total,item)=>total+(selected[item.id]??0)*item.unitAmount,0),[items,selected]);
  const selectedTotal=useMemo(()=>items.reduce((total,item)=>{
    const qty=selected[item.id]??0;
    const unitPrice=customPrices[item.id]!==undefined?customPrices[item.id]:item.unitAmount;
    return total+qty*unitPrice;
  },0),[items,selected,customPrices]);

  const hasPriceAdjustments=useMemo(()=>{
    return items.some(item=>{
      const qty=selected[item.id]??0;
      return qty>0&&customPrices[item.id]!==undefined&&customPrices[item.id]!==item.unitAmount;
    });
  },[items,selected,customPrices]);

  const totalDiffPercent=originalTotal>0?Math.round(((selectedTotal-originalTotal)/originalTotal)*100):0;

  const getUnitPrice=(item:MarketListingCard)=>{
    return customPrices[item.id]!==undefined?customPrices[item.id]:item.unitAmount;
  };

  const adjustPricePercent=(item:MarketListingCard,percent:number)=>{
    const raw=Math.round(item.unitAmount*(1+percent/100));
    const rounded=currency==='IDR'&&item.unitAmount>=10000?Math.round(raw/1000)*1000:raw;
    const finalPrice=Math.max(1,rounded);
    setCustomPrices(prev=>({...prev,[item.id]:finalPrice}));
  };

  const setPricePercent=(item:MarketListingCard,percent:number)=>{
    const raw=Math.round(item.unitAmount*(1+percent/100));
    const rounded=currency==='IDR'&&item.unitAmount>=10000?Math.round(raw/1000)*1000:raw;
    setCustomPrices(prev=>({...prev,[item.id]:Math.max(1,rounded)}));
  };

  const resetPrice=(id:string)=>{
    setCustomPrices(prev=>{
      const next={...prev};
      delete next[id];
      return next;
    });
  };

  const change=(id:string,delta:number,maximum:number)=>setSelected(current=>{
    const next=Math.max(0,Math.min(maximum,(current[id]??0)+delta));
    return {...current,[id]:next};
  });

  const setItemExact=(id:string,count:number,maximum:number)=>setSelected(current=>({
    ...current,
    [id]:Math.max(0,Math.min(maximum,count)),
  }));

  const selectAll=()=>setSelected(Object.fromEntries(items.map(item=>[item.id,availableFor(item)])));

  const selectPlaysets=()=>setSelected(
    Object.fromEntries(items.map(item=>[item.id,Math.min(4,availableFor(item))]))
  );

  const clearAll=()=>setSelected({});

  const removeListingItem=async(item:MarketListingCard,index:number)=>{
    if(!canManageListing||listingType!=='WTS'||readOnly||previewOnly||items.length<=1||removingItemIndex!==null)return;
    setRemovingItemIndex(index);
    try{
      const response=await fetch(`/api/listings/${encodeURIComponent(listingId)}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'remove-item',itemIndex:index})});
      const payload=await response.json() as {error?:string};
      if(!response.ok)throw new Error(payload.error||t('This card could not be removed. Refresh and try again.','Kartu tidak dapat dihapus. Muat ulang dan coba lagi.'));
      toast.success(t('Card removed from listing.','Kartu dihapus dari listing.'));
      router.refresh();
    }catch(error){toast.error(error instanceof Error?error.message:t('This card could not be removed. Refresh and try again.','Kartu tidak dapat dihapus. Muat ulang dan coba lagi.'))}
    finally{setRemovingItemIndex(null);setConfirmRemoveItem(null)}
  };

  const totalAvailable=useMemo(()=>items.reduce((sum,item)=>sum+availableFor(item),0),[items,readOnly]);
  const hasPlaysetOpportunities=useMemo(()=>items.some(item=>availableFor(item)>=4),[items,readOnly]);

  const isBuying=listingType==='WTS';
  const acceptsOffers=!isBuying||negotiable;
  const isProductListing=items.some(item=>Boolean(item.sealedProductId));
  const isMixedListing=isProductListing&&items.some(item=>!item.sealedProductId&&!item.generalProduct);
  const isSealedRequest=listingType==='WTB'&&isProductListing;
  const actionLabel=isBuying?t('Make offer','Ajukan penawaran'):isSealedRequest?t('Offer product','Tawarkan produk'):t('Offer cards','Tawarkan kartu');
  const openOfferConversation=(offerId:string)=>window.dispatchEvent(new CustomEvent('vivreplay:open-market-offer',{detail:offerId}));
  useEffect(()=>{
    let active=true;
    if(sessionPending)return()=>{active=false};
    if(!session?.user||readOnly||previewOnly||!acceptsOffers){setOfferCheckComplete(true);return()=>{active=false};}
    setOfferCheckComplete(false);
    const controller=new AbortController();
    void fetch(`/api/listings/${encodeURIComponent(listingId)}/offers`,{cache:'no-store',signal:controller.signal})
      .then(async response=>response.ok?await response.json() as {offer?:ActiveListingOffer|null}:null)
      .then(payload=>{
        if(!active||!payload?.offer)return;
        restoreActiveOffer(payload.offer);
      })
      .catch(()=>{})
      .finally(()=>{if(active)setOfferCheckComplete(true)});
    return()=>{active=false;controller.abort()};
  },[listingId,session?.user.id,sessionPending,readOnly,previewOnly,acceptsOffers,items,restoreActiveOffer]);
  const continueOffer=async()=>{
    if(previewOnly)return;
    if(!session){window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));return;}
    if(isSealedRequest&&(!sealedOfferPhotos.length||Object.values(sealedOfferParcel).some(value=>!Number(value)))){toast.error(t('Add a product photo and packed dimensions before sending.','Tambahkan foto produk dan ukuran paket sebelum mengirim.'));return;}
    setSubmitting(true);try{const offerItems=items.flatMap(item=>{const quantity=selected[item.id]??0;if(!quantity)return[];const unitAmount=getUnitPrice(item);return [{printingId:item.id,quantity,unitAmount,...(item.sealedProductId?{sealedProductId:item.sealedProductId,productType:item.productType==='GENERAL'?'GENERAL':'SEALED',...(isSealedRequest?{condition:sealedOfferCondition,notes:sealedOfferNotes,photoIds:sealedOfferPhotos,parcel:Object.fromEntries(Object.entries(sealedOfferParcel).map(([key,value])=>[key,Number(value)]))}:{})}:{})}];});const response=await fetch(`/api/listings/${encodeURIComponent(listingId)}/offers`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:isBuying?'BUY':'SELL',items:offerItems,amount:selectedTotal,currency})});const payload=await response.json() as {id?:string;actorId?:string;status?:string;expiresAt?:string;error?:string;offerId?:string};if(!response.ok){if(response.status===409&&payload.offerId){const currentResponse=await fetch(`/api/listings/${encodeURIComponent(listingId)}/offers`,{cache:'no-store'});const current=await currentResponse.json() as {offer?:ActiveListingOffer|null};if(currentResponse.ok&&current.offer&&restoreActiveOffer(current.offer)){setOfferCheckComplete(true);toast.info(t('An open offer already exists.','Penawaran masih terbuka.'),{action:{label:t('See offer','Lihat penawaran'),onClick:()=>openOfferConversation(current.offer!.id)}});return;}}throw new Error(payload.error??t('We could not send your offer.','Gagal mengirimkan penawaran Anda.'));}const id=payload.id;if(!id)throw new Error(t('We could not confirm your offer. Refresh and check your Offers.','Penawaran belum dapat dikonfirmasi. Muat ulang dan periksa Penawaran Anda.'));setActiveOffer({id,actorId:payload.actorId??session.user.id,viewerIsActor:true,items:offerItems,amount:selectedTotal,currency,expiresAt:payload.expiresAt??null});setOfferJustSent(true);setOfferCheckComplete(true);toast.success(isBuying?t('Offer sent to the seller.','Penawaran dikirim ke penjual.'):isSealedRequest?t('Product offer sent to the buyer.','Penawaran produk dikirim ke pembeli.'):t('Your cards were offered to the buyer.','Kartu Anda ditawarkan ke pembeli.'),{action:{label:t('See offer','Lihat penawaran'),onClick:()=>openOfferConversation(id)}});}catch(error){const message=error instanceof Error?error.message:'';const localized=language==='ID'&&message.includes('listing is no longer active')?'Listing ini sudah tidak aktif.':language==='ID'&&message.includes('listing has expired')?'Listing ini sudah kedaluwarsa.':language==='ID'&&message.includes('firm price')?'Listing ini menggunakan harga pas dan tidak menerima penawaran.':language==='ID'&&message.includes('Offer total must match')?'Total penawaran harus sesuai dengan harga tiap kartu.':message||t('We could not send your offer.','Gagal mengirimkan penawaran Anda.');toast.error(localized)}
  };
  const uploadSealedOfferPhotos=async(files:FileList|null)=>{
    if(!files?.length)return;
    const selectedFiles=Array.from(files).slice(0,6-sealedOfferPhotos.length);
    setSealedPhotoBusy(true);
    try{const ids:string[]=[];for(const file of selectedFiles){const form=new FormData();form.set('photo',file);const response=await fetch('/api/market/product-photos',{method:'POST',body:form});const payload=await response.json() as {id?:string;error?:string};if(!response.ok||!payload.id)throw new Error(payload.error||t('Photo could not be uploaded.','Foto gagal diunggah.'));ids.push(payload.id)}setSealedOfferPhotos(current=>[...current,...ids]);}
    catch(error){toast.error(error instanceof Error?error.message:t('Photo could not be uploaded.','Foto gagal diunggah.'))}
    finally{setSealedPhotoBusy(false)}
  };
  const buySelected=()=>{
    if(previewOnly)return;
    if(!session){window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));return;}
    const orderItems=items.flatMap(item=>{const quantity=selected[item.id]??0;return quantity?[{printingId:item.id,quantity}]:[];});
    const query=new URLSearchParams({listing:listingId,items:JSON.stringify(orderItems)});
    router.push(`/checkout/market?${query.toString()}`);
  };
  const addSelectedToCart=()=>{
    if(previewOnly)return;
    if(!session){window.dispatchEvent(new CustomEvent('vivreplay:open-auth',{detail:'sign-in'}));return;}
    if(selectionInCart){window.dispatchEvent(new Event('vivreplay:open-market-cart'));return;}
    const cartKey='vivreplay-market-cart-v1';
    let cart:{lines:{listingId:string;listingTitle:string;items:{printingId:string;quantity:number}[]}[]}={lines:[]};
    try{const saved=JSON.parse(window.localStorage.getItem(cartKey)||'null');if(saved&&Array.isArray(saved.lines))cart={lines:saved.lines.filter((line:{listingId?:unknown;items?:unknown})=>typeof line.listingId==='string'&&Array.isArray(line.items)).map((line:{listingId:string;listingTitle?:string;items:{printingId:string;quantity:number}[]})=>({listingId:line.listingId,listingTitle:line.listingTitle??'',items:line.items.filter(item=>typeof item.printingId==='string'&&Number.isInteger(item.quantity)&&item.quantity>0).map(item=>({printingId:item.printingId,quantity:item.quantity}))}))};}catch{}
    if(!cart.lines.some(line=>line.listingId===listingId)&&cart.lines.length>=10){toast.error(t('Your cart is full. Check out a seller’s items or remove a listing to make room.','Keranjang penuh. Checkout item penjual atau hapus listing untuk menambah item lain.'));return;}
    const incoming=items.flatMap(item=>selected[item.id]?[{printingId:item.id,quantity:Math.min(99,selected[item.id])}]:[]);
    const current=cart.lines.find(line=>line.listingId===listingId);
    if(current){for(const item of incoming){const existing=current.items.find(line=>line.printingId===item.printingId);const available=items.find(listingItem=>listingItem.id===item.printingId)?.quantity??item.quantity;if(existing)existing.quantity=Math.min(99,available,Math.max(existing.quantity,item.quantity));else current.items.push({...item,quantity:Math.min(99,available,item.quantity)});}}
    else cart.lines.push({listingId,listingTitle:listingTitle??t('Card listing','Listing kartu'),items:incoming});
    window.localStorage.setItem(cartKey,JSON.stringify(cart));window.dispatchEvent(new Event('vivreplay:market-cart-updated'));
    toast.success(current?t('Cart updated','Keranjang diperbarui'):t('Added to cart','Ditambahkan ke keranjang'),{action:{label:t('View cart','Lihat keranjang'),onClick:()=>window.dispatchEvent(new Event('vivreplay:open-market-cart'))}});
  };

  return <section className="market-listing-cards" aria-label={isMixedListing?t('Cards and products in this listing','Kartu dan produk dalam listing ini'):isProductListing?t('Products in this listing','Produk dalam listing ini'):t('Cards in this listing','Kartu dalam listing ini')}>
    <header className="market-listing-cards-header">
      <div className="market-listing-cards-heading">
        <h2>{isMixedListing?t('Cards and products','Kartu dan produk'):items.some(item=>item.sealedProductId)?t('Products in this listing','Produk dalam listing ini'):t('Cards in this listing','Kartu dalam listing ini')}</h2>
        {canManageListing&&listingType==='WTS'&&!items.some(item=>item.sealedProductId)&&(
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="button secondary market-listing-add-cards font-bold gap-1.5"
            onClick={()=>setAddCardsOpen(true)}
          >
            <Plus size={15} weight="bold"/>
            <span>{t('Add cards','Tambah kartu')}</span>
          </Button>
        )}
        {!readOnly&&totalAvailable>0&&offerCheckComplete&&!activeOffer&&!submitting&&!singleCopyListing&&<div className="market-listing-bulk-actions" role="toolbar" aria-label={t('Bulk card selection','Pilihan borongan kartu')}>
          <button
            type="button"
            className={`market-bulk-btn ${selectedCount===totalAvailable?'is-active':''}`}
            onClick={selectAll}
            title={t('Select all available cards across this listing','Pilih semua kartu yang tersedia di listing ini')}
          >
            {t('Take all','Ambil semua')} <small>({totalAvailable})</small>
          </button>
          {hasPlaysetOpportunities && (
            <button
              type="button"
              className="market-bulk-btn"
              onClick={selectPlaysets}
              title={t('Select up to 4 copies (playset) for each card','Pilih hingga 4 salinan (playset) per kartu')}
            >
              {t('Playset (4×) all','Playset (4×) semua')}
            </button>
          )}
          {selectedCount>0 && (
            <button
              type="button"
              className="market-bulk-btn is-clear"
              onClick={clearAll}
              title={t('Clear selected cards','Hapus pilihan kartu')}
            >
              {t('Reset','Reset')}
            </button>
          )}
        </div>}
        <div className="market-view-toggle market-listing-view-toggle" role="group" aria-label={t('Card layout','Tata letak kartu')}>
          <button type="button" className={cardsView==='grid'?'active':''} onClick={()=>setCardsView('grid')} aria-label={t('Grid view','Tampilan kisi')} aria-pressed={cardsView==='grid'}><Grid size={16}/></button>
          <button type="button" className={cardsView==='list'?'active':''} onClick={()=>setCardsView('list')} aria-label={t('List view','Tampilan daftar')} aria-pressed={cardsView==='list'}><List size={16}/></button>
        </div>
      </div>
    </header>
    <div className={`market-listing-card-grid is-${cardsView}`}>
      {items.map((item,index)=>{
        const amount=selected[item.id]??0;
        const availableQuantity=availableFor(item);
        const stackQuantity=Math.min(4,Math.max(1,Math.min(item.quantity,availableQuantity+(item.heldQuantity??0))));
        const unitPrice=getUnitPrice(item);
        const diffPercent=item.unitAmount>0?Math.round(((unitPrice-item.unitAmount)/item.unitAmount)*100):0;
        return <article className={`deck-card-stack market-listing-card ${availableQuantity>1?'has-printing-stack':''} ${amount?'is-selected':''} ${availableQuantity===0?'is-unavailable':''} ${draggingIndex===index?'is-reordering':''}`} key={`${item.instanceId??item.id}-${index}`} onDragOver={event=>{if(canManageListing&&listingType==='WTS'&&draggingIndex!==null)event.preventDefault()}} onDrop={event=>{if(!canManageListing||listingType!=='WTS'||draggingIndex===null)return;event.preventDefault();const next=[...items];const [moved]=next.splice(draggingIndex,1);next.splice(index,0,moved);setDraggingIndex(null);if(next.some((entry,position)=>entry!==items[position]))onReorder?.(next)}}>
          <div className="card-stage printing-stack deck-printing-stack market-listing-card-stage">
            {Array.from({length:Math.min(stackQuantity,4)},(_,index)=>(
              <div className="stacked-printing" style={{'--stack-index':index} as React.CSSProperties} key={index}>
                {index===0 ? (
                  <div
                    className="deck-stack-art"
                    title={item.card.name}
                    onClick={item.sealedProductId?undefined:()=>{setPreview(item.card);setPreviewPrintingId(item.id)}}
                    role={item.sealedProductId?undefined:'button'}
                    tabIndex={item.sealedProductId?undefined:0}
                    onKeyDown={item.sealedProductId?undefined:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setPreview(item.card);setPreviewPrintingId(item.id);}}}
                  >
                    <ListingItemArt item={item}/>
                  </div>
                ) : (
                  <ListingItemArt item={item}/>
                )}
              </div>
            ))}
            {availableQuantity>1 && <b>×{availableQuantity}</b>}
            {Number(item.soldQuantity)>0&&availableQuantity>0&&<span className="market-listing-card-sold-count">{language==='ID'?`${item.soldQuantity} terjual`:`${item.soldQuantity} sold`}</span>}
            {!item.sealedProductId&&<button type="button" className="deck-info-action market-icon-action market-listing-info" onClick={()=>{setPreview(item.card);setPreviewPrintingId(item.id)}} aria-label={`View ${item.card.name} details`}><Info size={13}/></button>}
            {!readOnly&&!item.sealedProductId&&<div className="market-listing-card-utility-actions">
              {listingType==='WTS'&&<button type="button" className="button secondary is-icon-only market-icon-action market-listing-add-vault" disabled={previewOnly} onClick={()=>setVaultTarget(item)} aria-label={t('Add an owned copy to Vault','Simpan salinan milik Anda ke Koleksi')} title={t('Add an owned copy to Vault','Simpan salinan milik Anda ke Koleksi')}><Plus size={17}/></button>}
              <WishlistButton printingId={item.id} language={language} iconOnly disabled={previewOnly}/>
            </div>}
            {!readOnly&&offerCheckComplete&&!activeOffer&&!submitting&&!singleCopyListing&&availableQuantity>0&&<span className="deck-stack-actions market-listing-quantity" aria-label={`Select ${item.card.name}`}>
              <button type="button" onClick={()=>change(item.id,-1,availableQuantity)} disabled={!amount} aria-label={`Remove one ${item.card.name}`}><Minus size={13}/></button>
              <button type="button" onClick={()=>change(item.id,1,availableQuantity)} disabled={amount===availableQuantity} aria-label={`Add one ${item.card.name}`}><Plus size={13}/></button>
              {availableQuantity>1&&(()=>{
                const showPlayset=availableQuantity>=4&&amount<4;
                const targetQty=showPlayset?4:(amount===availableQuantity?0:availableQuantity);
                const label=showPlayset?'4×':(amount===availableQuantity?'0':(availableQuantity===4?'4×':t('All','Semua')));
                const title=showPlayset?t('Take playset of 4','Ambil playset 4×'):(amount===availableQuantity?t('Deselect card','Batalkan pilihan kartu'):t(`Take all ${availableQuantity}`,`Ambil semua ${availableQuantity}`));
                return <button type="button" className={`market-card-quick-btn ${amount===availableQuantity||(showPlayset&&amount===4)?'is-active':''}`} onClick={()=>setItemExact(item.id,targetQty,availableQuantity)} title={title} aria-label={`${label} ${item.card.name}`}>{label}</button>;
              })()}
            </span>}
            {listingType==='WTS'&&(item.sold||(!readOnly&&availableQuantity===0))&&<span className="market-listing-card-unavailable">{language==='ID'?(item.sold?(item.salePending?'Baru terjual':'Terjual'):item.heldQuantity?'Dipesan':'Baru terjual'):(item.sold?(item.salePending?'Just sold':'Sold'):item.heldQuantity?'Reserved':'Just sold')}</span>}
          </div>
          <div className="market-listing-card-copy">
            <strong>{displayCardName(item.card.name,item.card.code)}</strong>
            {canManageListing&&listingType==='WTS'&&items.length>1&&<div className="market-listing-order-tools" aria-label={language==='ID'?'Pengaturan item listing':'Listing item controls'} aria-busy={reordering||removingItemIndex===index}><button type="button" className="market-listing-drag-handle" draggable={!reordering&&removingItemIndex===null} disabled={reordering||removingItemIndex!==null} aria-label={language==='ID'?`Pindahkan ${item.card.name}`:`Reorder ${item.card.name}`} title={language==='ID'?'Seret untuk mengubah urutan':'Drag to reorder'} onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(index));setDraggingIndex(index)}} onDragEnd={()=>setDraggingIndex(null)}><DotsSixVerticalIcon size={16}/></button><button type="button" aria-label={language==='ID'?`Pindahkan ${item.card.name} ke atas`:`Move ${item.card.name} up`} title={language==='ID'?'Pindah ke atas':'Move up'} disabled={reordering||removingItemIndex!==null||index===0} onClick={()=>{const next=[...items];next.splice(index-1,0,next.splice(index,1)[0]);onReorder?.(next)}}><ArrowUpIcon size={14}/></button><button type="button" aria-label={language==='ID'?`Pindahkan ${item.card.name} ke bawah`:`Move ${item.card.name} down`} title={language==='ID'?'Pindah ke bawah':'Move down'} disabled={reordering||removingItemIndex!==null||index===items.length-1} onClick={()=>{const next=[...items];next.splice(index+1,0,next.splice(index,1)[0]);onReorder?.(next)}}><ArrowDownIcon size={14}/></button><button type="button" className="market-listing-remove-item" aria-label={t(`Remove ${item.card.name} from listing`,`Hapus ${item.card.name} dari listing`)} title={t('Remove from listing','Hapus dari listing')} disabled={reordering||removingItemIndex!==null} onClick={()=>setConfirmRemoveItem({item,index})}><Trash size={14}/></button></div>}
            <small className="market-card-meta">{item.generalProduct?<><span>{generalMarketCategoryLabel(item.generalProduct.category,language)}</span>{[item.generalProduct.brand,item.generalProduct.model].filter(Boolean).map(value=><span key={value}>{value}</span>)}</>:item.sealedProductId?<><span>{item.card.setCode}</span><span>{item.language}</span><span>{item.card.variant}</span></>:<><span>{marketCardReference(item.card)}</span><span>{item.card.rarity}</span><span>{item.language}</span></>}</small>
            {item.generalProduct?.attributes&&Object.entries(item.generalProduct.attributes).some(([,value])=>Boolean(value))&&<small className="market-general-product-specs">{Object.entries(item.generalProduct.attributes).filter(([,value])=>Boolean(value)).map(([key,value])=><span key={key}><b>{GENERAL_SPEC_LABELS[key]?.[language==='ID'?1:0]??key}</b> {value}</span>)}</small>}
            <p className="market-listing-card-condition">{item.productType==='GRADED'?<><span>{[item.gradingCompany,item.grade].filter(Boolean).join(' ')}</span>{item.certification&&<small className="market-listing-certification">Cert {item.certification}</small>}</>:item.sealedProductId?<span>{productConditionLabel(item.condition,language)}</span>:<span>{item.condition}</span>}{!readOnly&&!singleCopyListing&&availableQuantity>0&&<em>{amount}/{availableQuantity} {t('selected','dipilih')}</em>}{item.heldQuantity? <em>{item.heldQuantity} {t('reserved','dipesan')}</em>:null}</p>
            <div className="market-listing-card-unit-price" aria-label={item.unitAmount>0?`${formatMoney(item.unitAmount,currency)} ${item.sealedProductId?t('per item','per item'):t('per card','per kartu')}: ${item.card.name}`:t('Price not set','Harga belum diatur')} title={item.unitAmount>0?`${formatMoney(item.unitAmount,currency)} ${item.sealedProductId?t('per item','per item'):t('per card','per kartu')}`:t('Price not set','Harga belum diatur')}>{canEditPrices?<MarketListingUnitPriceEdit listingId={listingId} title={listingTitle||''} listingType={listingType} cards={items.map(entry=>({printingId:entry.id,name:entry.card.name,quantity:entry.quantity,unitAmount:entry.unitAmount}))} cardIndex={index} currency={currency} language={language} onSaved={unitAmount=>onPriceSaved?.(index,unitAmount)}><span>{item.unitAmount>0?formatMoney(item.unitAmount,currency):t('Set price','Atur harga')}</span></MarketListingUnitPriceEdit>:item.unitAmount>0?formatMoney(item.unitAmount,currency):t('Price not set','Harga belum diatur')}</div>

            {!readOnly&&acceptsOffers&&offerCheckComplete&&!activeOffer&&!submitting&&amount>0 && (
              <div className="market-card-offer">
                <div className="market-card-offer-label">
                  <span>{item.sealedProductId?t('Offer per item','Tawaran per produk'):t('Offer price per card','Tawaran per kartu')}</span>
                  {unitPrice!==item.unitAmount && (
                    <span className={`market-card-offer-badge ${diffPercent<0?'is-below':'is-above'}`}>
                      {diffPercent>0?`+${diffPercent}%`:`${diffPercent}%`}
                    </span>
                  )}
                </div>
                <div className="market-card-offer-input-row">
                  <input
                    type="number"
                    min={1}
                    step={currency==='IDR'?1000:1}
                    value={unitPrice}
                    onChange={e=>{
                      const val=Math.max(1,Math.round(Number(e.target.value)||0));
                      setCustomPrices(prev=>({...prev,[item.id]:val}));
                    }}
                    aria-label={`${t('Offer price for','Tawaran harga untuk')} ${item.card.name}`}
                  />
                </div>
                <div className="market-card-offer-slider-wrap">
                  <div className="market-card-offer-slider-label"><span>{t('Compared with asking price','Dibanding harga penjual')}</span><output>{diffPercent===0?t('Ask','Pas'):`${diffPercent>0?'+':''}${diffPercent}%`}</output></div>
                  <div className="market-slider-wrap">
                    <Slider
                      className="market-card-offer-slider"
                      min={-50}
                      max={50}
                      step={1}
                      value={[Math.max(-50,Math.min(50,diffPercent))]}
                      onValueChange={([value])=>value!==undefined&&setPricePercent(item,value)}
                      aria-label={`${t('Offer price compared with asking price for','Tawaran dibanding harga penjual untuk')} ${item.card.name}`}
                    />
                    <div className="market-slider-checkpoints" aria-hidden="true">{Array.from({length:21},(_,index)=><i key={index} style={{left:`${index*5}%`}}/>)}</div>
                  </div>
                  <div className="market-card-offer-slider-range" aria-hidden="true"><span>−50%</span><span>{t('Ask','Pas')}</span><span>+50%</span></div>
                </div>
                <div className="market-card-offer-steppers">
                  <button
                    type="button"
                    onClick={()=>adjustPricePercent(item,-10)}
                    title={t('10% below asking','10% di bawah harga')}
                  >
                    -10%
                  </button>
                  <button
                    type="button"
                    onClick={()=>adjustPricePercent(item,-5)}
                    title={t('5% below asking','5% di bawah harga')}
                  >
                    -5%
                  </button>
                  <button
                    type="button"
                    className={unitPrice===item.unitAmount?'is-active':''}
                    onClick={()=>resetPrice(item.id)}
                    title={t('Reset to asking price','Kembalikan ke harga asli')}
                  >
                    {t('Ask','Pas')}
                  </button>
                  <button
                    type="button"
                    onClick={()=>adjustPricePercent(item,5)}
                    title={t('5% above asking','5% di atas harga')}
                  >
                    +5%
                  </button>
                  <button
                    type="button"
                    onClick={()=>adjustPricePercent(item,10)}
                    title={t('10% above asking','10% di atas harga')}
                  >
                    +10%
                  </button>
                </div>
                {amount>1 && (
                  <div className="market-card-offer-subtotal">
                    <small>{t('Line subtotal:','Subtotal baris:')}</small>
                    <strong>{formatMoney(amount*unitPrice,currency)}</strong>
                  </div>
                )}
              </div>
            )}
          </div>
        </article>;
      })}
    </div>
    {!readOnly&&isSealedRequest&&selectedCount>0&&!activeOffer&&<section className="market-sealed-offer-details" aria-label={t('Product details','Detail produk')}>
      <div className="market-sealed-offer-heading"><strong>{t('Product details','Detail produk')}</strong><span>{t('Add photos and packed size so the buyer can review delivery.','Tambahkan foto dan ukuran paket agar pembeli dapat memeriksa pengiriman.')}</span></div>
      <div className="market-sealed-offer-fields">
        <label>{t('Condition','Kondisi')}<select value={sealedOfferCondition} onChange={event=>setSealedOfferCondition(event.target.value)}>{(items.some(item=>item.productType==='GENERAL')?generalMarketConditionOptions:productConditionOptions(sealedProductById(items.find(item=>item.sealedProductId)?.sealedProductId)?.kind)).map(condition=><option key={condition} value={condition}>{items.some(item=>item.productType==='GENERAL')?generalMarketConditionLabel(condition,language):productConditionLabel(condition,language)}</option>)}</select></label>
        <label>{t('Packed weight (g)','Berat paket (g)')}<input type="number" min="10" value={sealedOfferParcel.weight} onChange={event=>setSealedOfferParcel(value=>({...value,weight:event.target.value}))}/></label>
        <label>{t('Length (cm)','Panjang (cm)')}<input type="number" min="1" value={sealedOfferParcel.length} onChange={event=>setSealedOfferParcel(value=>({...value,length:event.target.value}))}/></label>
        <label>{t('Width (cm)','Lebar (cm)')}<input type="number" min="1" value={sealedOfferParcel.width} onChange={event=>setSealedOfferParcel(value=>({...value,width:event.target.value}))}/></label>
        <label>{t('Height (cm)','Tinggi (cm)')}<input type="number" min="1" value={sealedOfferParcel.height} onChange={event=>setSealedOfferParcel(value=>({...value,height:event.target.value}))}/></label>
      </div>
      <div className="market-product-photo-section">
        <div className="market-product-photo-header">
          <strong>{t('Product photos','Foto produk')}</strong>
          <span>{sealedOfferPhotos.length} / 6</span>
        </div>
        <label className={`market-product-photo-upload${sealedOfferPhotos.length>=6?' is-full':''}`}>
          <UploadSimple size={20} weight="bold"/>
          <span>{sealedPhotoBusy?t('Uploading photos...','Mengunggah foto...'):t('Select product photos (multi-select supported)','Pilih foto produk (bisa multi-pilih)')}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={sealedPhotoBusy||sealedOfferPhotos.length>=6} onChange={event=>{void uploadSealedOfferPhotos(event.target.files);event.target.value='';}}/>
          <small>{t('Show the seal and any wear on the packaging (up to 6 photos).','Tampilkan segel dan kondisi kemasan (maks. 6 foto).')}</small>
        </label>
        {sealedOfferPhotos.length>0&&<div className="market-sealed-photos">{sealedOfferPhotos.map((photo,index)=><div key={photo} className="market-product-photo-card"><img src={`/api/market/product-photos/${photo}`} alt={t(`Product photo ${index+1}`,`Foto produk ${index+1}`)}/><button type="button" className="market-product-photo-remove" onClick={()=>setSealedOfferPhotos(current=>current.filter(id=>id!==photo))} aria-label={t('Remove photo','Hapus foto')}><X size={13} weight="bold"/></button></div>)}</div>}
      </div>
      {!sealedOfferReady&&<small className="market-sealed-offer-requirement" role="status">{sealedPhotoBusy?t('Uploading photos…','Mengunggah foto…'):t('Add at least one photo and enter all four packed measurements.','Tambahkan minimal satu foto dan isi keempat ukuran paket.')}</small>}
      <label>{t('Condition notes','Catatan kondisi')}<textarea maxLength={1000} value={sealedOfferNotes} onChange={event=>setSealedOfferNotes(event.target.value)} placeholder={t('Mention wear, damage, or missing pieces','Sebutkan tanda pemakaian, kerusakan, atau bagian yang tidak lengkap')}/></label>
    </section>}
    {canManageListing&&listingType==='WTS'&&!items.some(item=>item.sealedProductId)&&<MarketAddCardsModal key={addCardsOpen?'open':'closed'} open={addCardsOpen} listingId={listingId} listingItems={items.map(item=>({instanceId:item.instanceId,printingId:item.id,quantity:item.quantity,condition:item.condition,unitAmount:item.unitAmount,card:item.card,language:item.language}))} currency={currency} language={language} onClose={()=>setAddCardsOpen(false)} onAdded={cards=>{onItemsAdded?.(cards);router.refresh()}}/>}
    {preview&&<CardPreviewModal card={preview} initialPrintingId={previewPrintingId} printingIds={items.map(item=>item.id)} language={preview.language==='JP'?'JP':'EN'} cards={items.map(item=>item.card)} marketActions={!readOnly&&!previewOnly} onClose={()=>{setPreview(undefined);setPreviewPrintingId(undefined)}} onNavigate={(card,index)=>{setPreview(card);setPreviewPrintingId(items[index]?.id)}}/>}
    <AddEditItemModal key={`${vaultTarget?.id??'market-listing-card'}-${Boolean(vaultTarget)}`} open={Boolean(vaultTarget)} onClose={()=>setVaultTarget(null)} onSaved={()=>router.refresh()} initialCard={vaultTarget?.card} initialPrintingId={vaultTarget?.id} isAnonymous={!session?.user} language={language}/>
    <ConfirmDialog
      open={Boolean(confirmRemoveItem)}
      onOpenChange={open=>{if(!open&&removingItemIndex===null)setConfirmRemoveItem(null);}}
      title={confirmRemoveItem?t(`Remove ${confirmRemoveItem.item.card.name} from this listing? It will stay in your Vault.`,`Hapus ${confirmRemoveItem.item.card.name} dari listing ini? Kartu tetap ada di Vault Anda.`):''}
      confirmLabel={t('Remove','Hapus')}
      cancelLabel={t('Cancel','Batal')}
      busy={removingItemIndex!==null}
      onConfirm={()=>{if(confirmRemoveItem)void removeListingItem(confirmRemoveItem.item,confirmRemoveItem.index);}}
    />
    {!readOnly&&totalAvailable>0&&<footer className={`market-listing-selection${offerJustSent?' has-push-prompt':''}`} aria-live="polite">
      <div className="market-listing-selection-info">
        <span>{activeOffer?(activeOffer.viewerIsActor?t('Offer sent, awaiting a response.','Penawaran terkirim, menunggu tanggapan.'):t('A counteroffer is waiting for you.','Ada penawaran balik untuk Anda.')):selectedCount?(items.some(item=>item.sealedProductId)?language==='ID'?`${selectedCount} produk dipilih`:`${selectedCount} ${selectedCount===1?'item':'items'} selected`:language==='ID'?`${selectedCount} kartu dipilih`:`${selectedCount} ${selectedCount===1?'card':'cards'} selected`):t('Select cards to calculate a total','Pilih kartu untuk menghitung total')}</span>
        {!activeOffer&&selectedCount>0&&acceptsOffers&&<small>{t('Offers expire after 24 hours or when the listing ends.','Penawaran berakhir setelah 24 jam atau saat listing berakhir.')}</small>}
        {activeOffer?.expiresAt&&<small>{t('Expires','Berakhir')} {new Intl.DateTimeFormat(language==='ID'?'id-ID':'en-US',{dateStyle:'medium',timeStyle:'short'}).format(new Date(activeOffer.expiresAt.includes('T')?activeOffer.expiresAt:`${activeOffer.expiresAt.replace(' ','T')}Z`))}</small>}
        <div className="market-listing-pricing-block">
          {hasPriceAdjustments && originalTotal>0 && (
            <span className="market-listing-asking-total">
              <small>{t('Asking:','Harga listing:')}</small>
              <s>{formatMoney(originalTotal,currency)}</s>
            </span>
          )}
          <div className="market-listing-final-total">
            {(hasPriceAdjustments||activeOffer)&&<small>{activeOffer?(activeOffer.viewerIsActor?t('Offer amount:','Nilai penawaran:'):t('Counteroffer:','Penawaran balik:')):t('Your offer:','Tawaran Anda:')}</small>}
            <strong>{formatMoney(selectedTotal,currency)}</strong>
            {hasPriceAdjustments && totalDiffPercent!==0 && (
              <span className={`market-listing-diff-chip ${totalDiffPercent<0?'is-below':'is-above'}`}>
                {totalDiffPercent>0?`+${totalDiffPercent}%`:`${totalDiffPercent}%`}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="market-listing-selection-actions">
        {isBuying&&<button type="button" className="button market-buy-selected" disabled={!selectedCount||submitting||previewOnly} onClick={buySelected}>{singleCopyListing?t('Buy now','Beli sekarang'):t('Buy selected','Beli pilihan')}</button>}
        {isBuying&&!readOnly&&<button type="button" className={`button secondary market-add-cart${selectionInCart?' is-in-cart':''}`} title={selectionInCart?t('In cart, view cart','Sudah di keranjang, lihat keranjang'):t('Add selected cards to cart','Tambahkan kartu pilihan ke keranjang')} aria-label={selectionInCart?t('In cart, view cart','Sudah di keranjang, lihat keranjang'):t('Add selected cards to cart','Tambahkan kartu pilihan ke keranjang')} aria-pressed={selectionInCart} disabled={!selectedCount||submitting||previewOnly} onClick={addSelectedToCart}>{selectionInCart?<Check size={18}/>:<Cart size={18}/>}</button>}
        {activeOffer&&<button type="button" className="button market-listing-offer-action" onClick={()=>openOfferConversation(activeOffer.id)}>{activeOffer.viewerIsActor?t('See offer','Lihat penawaran'):t('Review counteroffer','Tinjau penawaran balik')}</button>}
        {!activeOffer&&acceptsOffers&&<button type="button" className="button market-listing-offer-action" disabled={!selectedCount||submitting||sealedPhotoBusy||(isSealedRequest&&!sealedOfferReady)||!offerCheckComplete||previewOnly} onClick={continueOffer}>{submitting?t('Sending...','Mengirim...'):!offerCheckComplete?t('Checking offer…','Memeriksa penawaran…'):session?(hasPriceAdjustments?t('Submit offer','Kirim penawaran'):actionLabel):(language==='ID'?`Masuk untuk ${isBuying?'menawar':'menawarkan'}`:`Sign in to ${actionLabel.toLowerCase()}`)}</button>}
        <ShareButton
          listingId={listingId}
          title={listingTitle ?? t('Card listing','Listing kartu')}
          path={marketListingPath(listingTitle??'Card listing',listingId)}
          cards={marketShareCards(items)}
          price={formatMoney(publicListingTotal, currency)}
          subtitle={language==='ID'?`${items.reduce((acc, it) => acc + it.quantity, 0)} kartu`:`${items.reduce((acc, it) => acc + it.quantity, 0)} ${items.reduce((acc, it) => acc + it.quantity, 0) === 1 ? 'card' : 'cards'}`}
          listingInfo={listingInfo}
          className="market-listing-share"
        />
      </div>
      {offerJustSent&&<PushNotificationPrompt language={language} message="offer"/>}
    </footer>}
  </section>;
}

function formatAuctionSharePrice(
  listing: Listing,
  auction: AuctionSummary | undefined | null,
  fallbackAmount: number,
  language: 'EN' | 'ID',
) {
  if (auction && auction.bidCount > 0 && auction.currentBid > 0) {
    if (auction.status !== 'ACTIVE') {
      return language === 'ID'
        ? `Bid pemenang ${formatMoney(auction.currentBid, listing.currency)}`
        : `Winning bid ${formatMoney(auction.currentBid, listing.currency)}`;
    }
    return language === 'ID'
      ? `Bid saat ini ${formatMoney(auction.currentBid, listing.currency)}`
      : `Current bid ${formatMoney(auction.currentBid, listing.currency)}`;
  }
  const openBid = auction?.startingBid || fallbackAmount;
  return language === 'ID'
    ? `Open bid mulai ${formatMoney(openBid, listing.currency)}`
    : `Open bid from ${formatMoney(openBid, listing.currency)}`;
}

export function MarketListingDetailView({
  listing,
  stored,
  sellerSocials = [],
  listingCards,
  primary,
  cardCount,
  isOwner = false,
  isAdmin = false,
  canEdit = isOwner,
  initialExpired = false,
  initialStatus = 'ACTIVE',
  reservedCount = 0,
  renewDurationDays = 7,
  auctionDetail = null,
  auctionSlots = [],
  auctionWatchers = [],
  currentUserId = null,
}: {
  listing: Listing;
  stored?: (Listing & { username: string }) | null;
  sellerSocials?: PublicSocialConnection[];
  listingCards: MarketListingCard[];
  primary: MarketListingCard;
  cardCount: number;
  isOwner?: boolean;
  isAdmin?: boolean;
  canEdit?: boolean;
  initialExpired?: boolean;
  initialStatus?: string;
  reservedCount?: number;
  renewDurationDays?: number;
  auctionDetail?: { auction: AuctionSummary; bids: AuctionBidRecord[] } | null;
  auctionSlots?: Array<{ auction: AuctionSummary; bids: AuctionBidRecord[] }>;
  auctionWatchers?: AuctionWatcher[];
  currentUserId?: string | null;
}) {
  const router=useRouter();
  const [language, setLanguage] = useState<'EN' | 'ID'>(useRouteLocale());
  const [listingTitle, setListingTitle] = useState(listing.title);
  const recoveredPrice=listingCards.reduce((sum,item)=>sum+Math.max(0,item.unitAmount)*Math.max(0,item.quantity),0);
  const [listingAmount, setListingAmount] = useState(listing.amount>0?listing.amount:recoveredPrice);
  const [listingNegotiable, setListingNegotiable] = useState(listing.negotiable!==false);
  const [sellerCoversBuyerFee, setSellerCoversBuyerFee] = useState(Boolean(listing.sellerCoversBuyerFee));
  const [editableCards, setEditableCards] = useState(listingCards);
  const [expiresAt, setExpiresAt] = useState<string | undefined>(listing.expiresAt);
  const [status, setStatus] = useState<string>(['SOLD','SOLD_PENDING'].includes(initialStatus)?initialStatus:initialStatus==='CLOSED'?'CLOSED':initialExpired?'EXPIRED':initialStatus);
  const [renewing, setRenewing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reorderingCards, setReorderingCards] = useState(false);
  const [previewRole, setPreviewRole] = useState<'buyer'|'seller'>(listing.type==='WTB'?'buyer':'seller');
  const listingGame: MarketGameScope = useMemo(() => {
    const games = new Set(editableCards.map(item => (item.card as {gameSlug?: string}).gameSlug ?? (/^PK-/i.test(item.card.code) ? 'pokemon' : 'one-piece')));
    return games.size > 1 ? 'all' : games.has('pokemon') ? 'pokemon' : 'one-piece';
  }, [editableCards]);

  useEffect(() => {
    const sync = () => setLanguage(window.localStorage.getItem('vivreplay-locale') === 'ID' ? 'ID' : 'EN');
    const onLocale = (event: Event) => setLanguage((event as CustomEvent<'EN' | 'ID'>).detail === 'ID' ? 'ID' : 'EN');
    sync();
    window.addEventListener('vivreplay:locale', onLocale);
    return () => window.removeEventListener('vivreplay:locale', onLocale);
  }, []);

  const t = (en: string, idStr: string) => language === 'ID' ? idStr : en;
  const saveCardOrder=async(nextCards:MarketListingCard[])=>{
    if(reorderingCards)return;
    const order=nextCards.map(card=>editableCards.indexOf(card));
    if(order.some(index=>index<0)||new Set(order).size!==editableCards.length)return;
    setReorderingCards(true);
    try{
      const response=await fetch(`/api/listings/${encodeURIComponent(listing.id)}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'reorder-items',order})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error||t('Card order could not be saved.','Urutan kartu tidak dapat disimpan.'));
      setEditableCards(nextCards);
      toast.success(t('Card order saved.','Urutan kartu disimpan.'));
    }catch(error){toast.error(error instanceof Error?error.message:t('Card order could not be saved.','Urutan kartu tidak dapat disimpan.'))}
    finally{setReorderingCards(false)}
  };
  const isBuying = listing.type === 'WTB';
  const canPreviewAsBuyer = isOwner || isAdmin;
  const ownerRole = isBuying?'buyer':'seller';
  const counterpartyPreview = canPreviewAsBuyer&&previewRole!==ownerRole;
  const ownerView = isOwner&&previewRole===ownerRole;
  const canEditListing = canEdit && ownerView;
  const typeLabel = isBuying ? t('Buying', 'Dicari') : t('Selling', 'Dijual');
  const shippingQuoteItems=useMemo(()=>editableCards.map(item=>({printingId:item.id,quantity:item.quantity,unitAmount:item.unitAmount})),[editableCards]);

  useEffect(()=>setPreviewRole(listing.type==='WTB'?'buyer':'seller'),[listing.id,listing.type]);

  const daysLeft = expiresAt ? getDaysUntilExpiration(expiresAt) : null;
  const isExpired = status !== 'ACTIVE' || (expiresAt ? isListingExpired(expiresAt) : false);
  const isPro = renewDurationDays > 7;
  const maxEarlyExtendDays = isPro ? 5 : 2;
  const activeAuctionSlots = auctionSlots.length > 0 ? auctionSlots : auctionDetail ? [auctionDetail] : [];
  const hasEndedZeroBidAuction = listing.type === 'WTA'
    && activeAuctionSlots.length > 0
    && activeAuctionSlots.every(slot => slot.auction.bidCount === 0 && (slot.auction.status !== 'ACTIVE' || hasTimestampPassed(slot.auction.endsAt)));
  const canExtend = isExpired || hasEndedZeroBidAuction || (daysLeft !== null && daysLeft <= maxEarlyExtendDays);

  const listingLanguages = useMemo(() => {
    const raw = [...new Set(editableCards.map(item => item.language).filter(Boolean))];
    if (raw.length) return raw;
    return [primary.language || 'EN'];
  }, [editableCards, primary.language]);

  const handleRenew = async () => {
    setRenewing(true);
    try {
      const res = await fetch(`/api/listings/${encodeURIComponent(listing.id)}/renew`, {
        method: 'POST',
      });
      const data = await res.json() as {ok?: boolean; expiresAt?: string; durationDays?: number; durationHours?: number; error?: string};
      if (!res.ok) throw new Error(data.error || 'Failed to renew listing');
      setExpiresAt(data.expiresAt);
      setStatus('ACTIVE');
      router.refresh();
      if (data.durationHours) {
        toast.success(language === 'ID' ? `Lelang diperbarui untuk ${data.durationHours} jam ke depan` : `Auction renewed for ${data.durationHours} hours`);
      } else {
        toast.success(language === 'ID' ? `Listing diperbarui untuk ${data.durationDays || renewDurationDays} hari ke depan` : `Listing renewed for ${data.durationDays || renewDurationDays} days`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not renew listing');
    } finally {
      setRenewing(false);
    }
  };

  const handleClose = async () => {
    if (!confirm(language === 'ID' ? 'Tutup listing ini?' : 'Close this listing?')) return;
    setClosing(true);
    try {
      const res = await fetch(`/api/listings/${encodeURIComponent(listing.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json() as {ok?: boolean; error?: string};
      if (!res.ok) throw new Error(data.error || 'Failed to close listing');
      setStatus('CLOSED');
      toast.success(language === 'ID' ? 'Listing ditutup' : 'Listing closed');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not close listing');
    } finally {
      setClosing(false);
    }
  };

  const isUnavailable = isExpired && (!ownerView || status === 'SOLD' || status === 'SOLD_PENDING');

  return (
    <main className={`page live-card-detail market-listing-detail${isUnavailable?' is-unavailable':''}`}>
      <article className="live-detail-layout market-listing-layout">
        <aside className="live-detail-art viewer-primary-art market-listing-primary">
          <ListingArtRotator
            items={editableCards}
            badge={isUnavailable ? (
              <span className={`market-listing-art-state is-${status.toLowerCase().replaceAll('_','-')}`}>
                {status==='SOLD_PENDING'?t('Just sold','Baru terjual'):status==='SOLD'?t('Sold','Terjual'):status==='CLOSED'?t('Closed','Ditutup'):t('Expired','Kedaluwarsa')}
              </span>
            ) : null}
          />
        </aside>

        <section className="live-detail-copy market-listing-copy">
          <header className="market-listing-heading">
            <div>
              <div className="market-listing-eyebrow-row">
                <div className="market-listing-eyebrow-left">
                  <span
                    className="market-listing-game-chip"
                    title={`${listingGame==='all'?(language==='ID'?'Beragam game':'Multiple games'):listingGame==='pokemon'?'Pokémon':'One Piece'} (${listingLanguages.join('/')})`}
                    aria-label={`${listingGame==='all'?(language==='ID'?'Beragam game':'Multiple games'):listingGame==='pokemon'?'Pokémon':'One Piece'} (${listingLanguages.join('/')})`}
                  >
                    <MarketGameMark gameSlug={listingGame} compact/>
                    <span className="market-listing-chip-divider" aria-hidden="true" />
                    <span className="market-listing-chip-lang">{listingLanguages.join('/')}</span>
                  </span>
                  <div className="market-listing-eyebrow-meta">
                    {listing.createdAt && <span className="market-listing-meta-created"><MarketTimestamp value={listing.createdAt}/></span>}
                    {expiresAt && (
                      <span className={`market-listing-meta-expiry${isExpired ? ' is-expired' : ''}`} title={expiresAt}>
                        {isExpired
                          ? (status === 'CLOSED' ? t('Closed', 'Ditutup') : status === 'SOLD' ? t('Sold', 'Terjual') : t('Expired', 'Kedaluwarsa'))
                          : daysLeft === null
                          ? t('Active', 'Aktif')
                          : language === 'ID'
                          ? `Berakhir dlm ${daysLeft} hari`
                          : `Ends in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`}
                      </span>
                    )}
                  </div>
                </div>
                {ownerView && (
                  <div className="market-listing-owner-actions">
                    <button
                      type="button"
                      className={`btn-renew${!canExtend ? ' is-disabled' : ''}`}
                      disabled={renewing || !canExtend}
                      onClick={canExtend ? handleRenew : undefined}
                      title={!canExtend
                        ? (language === 'ID' ? `Dapat diperpanjang saat tersisa ${maxEarlyExtendDays} hari atau kurang` : `Can be extended when ${maxEarlyExtendDays} days or less remain`)
                        : undefined}
                      aria-label={isExpired ? t('Renew listing', 'Perbarui listing') : t('Extend listing', 'Perpanjang listing')}
                    >
                      <Renew size={14} />
                      <span>{renewing ? t('Saving…', 'Menyimpan…') : isExpired ? t('Renew', 'Perbarui') : t('Extend', 'Perpanjang')}</span>
                    </button>
                    {!isExpired && (
                      <>
                        <ShareButton
                          listingId={listing.id}
                          title={listingTitle}
                          path={marketListingPath(listingTitle,listing.id)}
                          cards={marketShareCards(editableCards)}
                          price={listing.type === 'WTA'
                            ? formatAuctionSharePrice(listing, auctionDetail?.auction ?? listing.auction, listingAmount, language)
                            : formatMoney(listingAmount, listing.currency)}
                          subtitle={language==='ID'?`${editableCards.reduce((acc, it) => acc + it.quantity, 0)} kartu`:`${editableCards.reduce((acc, it) => acc + it.quantity, 0)} ${editableCards.reduce((acc, it) => acc + it.quantity, 0) === 1 ? 'card' : 'cards'}`}
                          listingInfo={{seller:listing.seller,city:listing.city,expiresAt:expiresAt??undefined}}
                          className="market-listing-share"
                        />
                        <button
                          type="button"
                          className="btn-close"
                          disabled={closing}
                          onClick={handleClose}
                          aria-label={t('Close listing', 'Tutup listing')}
                        >
                          <X size={14} />
                          <span>{closing ? t('Closing…', 'Menutup…') : t('Close', 'Tutup')}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {canEditListing?<MarketListingTitleEdit listingId={listing.id} title={listingTitle} language={language} onSaved={updated=>{setListingTitle(updated);router.replace(marketListingPath(updated,listing.id),{scroll:false})}}><h1><span>{listingTitle}</span></h1></MarketListingTitleEdit>:<div className="market-listing-title-edit-row"><h1><span>{listingTitle}</span></h1></div>}
            </div>
            <span className={`market-listing-status ${isBuying ? 'is-buying' : listing.type === 'WTA' ? 'is-wta' : 'is-selling'}`}>{listing.type === 'WTA' ? t('Auction', 'Lelang') : typeLabel}</span>
          </header>

          <dl className="market-listing-facts">
            <div>
              <dt>{t('Price', 'Harga')}</dt>
              <dd className="market-listing-price-value">{canEditListing?<MarketListingPriceEdit listingId={listing.id} title={listingTitle} listingType={listing.type==='WTB'?'WTB':'WTS'} amount={listingAmount} currency={listing.currency} cards={editableCards.map(item=>({printingId:item.id,name:item.card.name,quantity:item.quantity,unitAmount:item.unitAmount}))} language={language} onSaved={updated=>{setListingAmount(updated.amount);setEditableCards(current=>current.map((item,index)=>({...item,unitAmount:updated.prices[index]??item.unitAmount})))}}><span>{listingAmount>0?formatMoney(listingAmount, listing.currency):t('Set price','Atur harga')}</span></MarketListingPriceEdit>:listingAmount>0?<span>{formatMoney(listingAmount, listing.currency)}</span>:<span>{t('Price not set','Harga belum diatur')}</span>}</dd>
            </div>
            {cardCount>1&&<div>
              <dt>{t('Cards', 'Kartu')}</dt>
              <dd>{cardCount}</dd>
            </div>}
            {listing.type==='WTS'&&<div>
              <dt>{t('Price terms','Ketentuan harga')}</dt>
              <dd>{canEditListing&&!editableCards.some(item=>item.sealedProductId)?<MarketListingPriceTerms listingId={listing.id} negotiable={listingNegotiable} language={language} onSaved={setListingNegotiable}/>:listingNegotiable===false?t('Firm price','Harga pas'):t('Negotiable','Bisa ditawar')}</dd>
            </div>}
            {listing.type==='WTS'&&(canEditListing||sellerCoversBuyerFee)&&<div>
              <dt>{t('Buyer service fee','Biaya layanan pembeli')}</dt>
              <dd>{canEditListing&&!editableCards.some(item=>item.sealedProductId)?<MarketListingBuyerFeeToggle listingId={listing.id} sellerCoversBuyerFee={sellerCoversBuyerFee} language={language} onSaved={setSellerCoversBuyerFee}/>:<span style={{display:'inline-block',padding:'2px 8px',borderRadius:'999px',background:'color-mix(in srgb, #2f9b67 16%, var(--surface))',color:'#20754a',border:'1px solid color-mix(in srgb, #2f9b67 35%, transparent)',fontSize:'11.5px',fontWeight:700}}>{t('0% Buyer Fee','0% Biaya Pembeli')}</span>}</dd>
            </div>}
            {isBuying ? <div>
              <dt>{t('Location', 'Lokasi')}</dt>
      <dd>{listing.city}{!ownerView&&<WantedListingShippingOptions listingId={listing.id} destinationCity={listing.city} items={shippingQuoteItems} language={language} previewOnly={counterpartyPreview}/>}</dd>
            </div> : ownerView ? <div>
              <dt>{t('Ships from', 'Dikirim dari')}</dt>
              <dd className="market-listing-shipping-origin"><span>{listing.city}</span><ShippingCouriers couriers={listing.shippingCouriers??[]} language={language} maxVisible={2}/></dd>
            </div> : <ShippingOptions listingId={listing.id} courierCount={listing.shippingOptionCount??0} couriers={listing.shippingCouriers??[]} items={shippingQuoteItems}/>}
          </dl>

          {isUnavailable && (
            <div className={`market-expired-banner is-${status.toLowerCase().replaceAll('_','-')}`} role="status">
              <span className="market-expired-banner-icon" aria-hidden="true">
                {status === 'SOLD' ? <CheckCircleIcon size={17} weight="bold" /> :
                 status === 'SOLD_PENDING' ? <ClockIcon size={17} weight="bold" /> :
                 status === 'CLOSED' ? <XCircleIcon size={17} weight="bold" /> :
                 <WarningCircleIcon size={17} weight="bold" />}
              </span>
              <div className="market-expired-banner-body">
                <strong>{status === 'SOLD_PENDING' ? t('Just sold', 'Baru terjual') : status === 'SOLD' ? t('Sold', 'Terjual') : status === 'CLOSED' ? t('This listing has been closed', 'Listing ini telah ditutup') : t('This listing has expired', 'Listing ini telah kedaluwarsa')}</strong>
                <p>{status === 'SOLD_PENDING' ? t('The order is on its way. This listing stays here while the buyer receives and checks the cards.', 'Pesanan sedang dikirim. Listing ini tetap ditampilkan saat pembeli menerima dan memeriksa kartu.') : status === 'SOLD' ? t('The cards are no longer available.', 'Kartu tidak lagi tersedia.') : status === 'CLOSED' ? t('This listing is no longer accepting offers.', 'Listing ini tidak lagi menerima penawaran.') : t('The seller has not renewed this listing and it is no longer accepting offers.', 'Penjual belum memperbarui listing ini dan tidak lagi menerima penawaran.')}</p>
              </div>
            </div>
          )}

          {status==='ACTIVE' && listing.type==='WTS' && reservedCount>0 && <p className={`market-listing-reserved-note${cardCount===0?' is-full':''}`} role="status"><ClockIcon size={16} weight="regular" aria-hidden="true"/><span>{ownerView?t(`${reservedCount} ${reservedCount===1?'copy is':'copies are'} reserved during checkout. Unpaid checkouts release them automatically.`,`${reservedCount} kartu sedang dipesan. Jika pembayaran tidak selesai, kartu tersedia kembali.`):cardCount===0?t('All copies are in checkout. Unpaid checkouts release them automatically.','Semua kartu sedang di-checkout. Jika pembayaran tidak selesai, kartu tersedia kembali.'):t(`${reservedCount} ${reservedCount===1?'copy is':'copies are'} in checkout. Available quantities are shown below.`,`${reservedCount} kartu sedang di-checkout. Jumlah yang tersedia ada di bawah.`)}</span></p>}

          <div className="market-listing-seller-toolbar">
            <section className="market-listing-seller" aria-label={isBuying ? t('Request owner','Pemilik permintaan') : t('Listing seller','Penjual listing')}>
              <span>{listing.seller.slice(0, 1).toUpperCase()}</span>
              <div className="market-listing-seller-copy">
                <small>{isBuying ? t('Buyer', 'Pembeli') : t('Seller', 'Penjual')}</small>
                <div className="market-listing-seller-name"><strong>{stored ? <Link href={`/players/${stored.username}`}>{listing.seller}</Link> : listing.seller}</strong><MarketReputation listingId={listing.id} username={stored?.username} language={language} role={isBuying?'buyer':'seller'}/></div>
                {sellerSocials.length > 0 && (
                  <div className="market-seller-socials" aria-label={t('Verified seller socials', 'Media sosial penjual terverifikasi')}>
                    {sellerSocials.map((conn) => {
                      const url = socialProfileUrl(conn);
                      const label = socialDisplayHandle(conn);
                      const pLower = conn.platform.toLowerCase();
                      const icon =
                        pLower === 'instagram' ? <InstagramLogo size={12} weight="fill" /> :
                        pLower === 'facebook' ? <FacebookLogo size={12} weight="fill" /> :
                        pLower === 'threads' ? <ThreadsLogo size={12} weight="fill" /> :
                        <Globe size={12} />;
                      const inner = (
                        <>
                          <span className={`market-seller-social-icon is-${pLower}`}>{icon}</span>
                          <span>{label}</span>
                          <SealCheck size={11} weight="fill" className="market-seller-social-verified" aria-hidden="true" />
                        </>
                      );
                      return url ? (
                        <a
                          key={`${conn.platform}:${conn.platformAccountId}`}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="market-seller-social-chip"
                          title={t(`Verified ${conn.platform}: ${label}`, `${conn.platform} terverifikasi: ${label}`)}
                        >
                          {inner}
                        </a>
                      ) : (
                        <span key={`${conn.platform}:${conn.platformAccountId}`} className="market-seller-social-chip">
                          {inner}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
            <div className="market-listing-utility-actions">
              {ownerView && (
                <ShareButton
                  listingId={listing.id}
                  title={listingTitle}
                  path={marketListingPath(listingTitle,listing.id)}
                  cards={marketShareCards(editableCards)}
                  price={listing.type === 'WTA'
                    ? formatAuctionSharePrice(listing, auctionDetail?.auction ?? listing.auction, listingAmount, language)
                    : formatMoney(listingAmount, listing.currency)}
                  subtitle={language==='ID'?`${editableCards.reduce((acc, it) => acc + it.quantity, 0)} kartu`:`${editableCards.reduce((acc, it) => acc + it.quantity, 0)} ${editableCards.reduce((acc, it) => acc + it.quantity, 0) === 1 ? 'card' : 'cards'}`}
                  listingInfo={{seller:listing.seller,city:listing.city,expiresAt:expiresAt??undefined}}
                  className="market-listing-share"
                />
              )}
              {!ownerView&&<><FeedbackLaunchButton request={{initialCategory:'market-report',listingId:listing.id,cardCode:editableCards.length===1?editableCards[0].card.code:undefined,printingId:editableCards.length===1?editableCards[0].id:undefined,cardOptions:editableCards.map(item=>({cardCode:item.card.code,printingId:item.id,label:`${item.card.name} (${marketCardReference(item.card)})${item.card.variant?` / ${item.card.variant}`:''} / ${item.language}`}))}} className="market-report-link" disabled={counterpartyPreview} title={t('Report listing','Laporkan listing')} ariaLabel={t('Report listing','Laporkan listing')}><Flag size={16} aria-hidden="true"/><span>{t('Report','Laporkan')}</span></FeedbackLaunchButton><SaveListingButton listingId={listing.id} language={language} iconOnly disabled={counterpartyPreview}/></>}
              {canPreviewAsBuyer&&<div className="market-listing-preview-control"><span>{t('View as','Lihat sebagai')}</span><div className="market-listing-view-as-toggle" role="group" aria-label={t('Preview listing as','Pratinjau listing sebagai')}><button type="button" aria-pressed={previewRole==='buyer'} onClick={()=>setPreviewRole('buyer')}>{t('Buyer','Pembeli')}</button><button type="button" aria-pressed={previewRole==='seller'} onClick={()=>setPreviewRole('seller')}>{t('Seller','Penjual')}</button></div></div>}
            </div>
          </div>

          {ownerView && !counterpartyPreview && (
            <MarketListingSocialStatus listingId={listing.id} language={language} />
          )}

          {listing.type === 'WTA' && (auctionSlots.length > 0 ? auctionSlots : auctionDetail ? [auctionDetail] : []).map((slot, index) => {
            const slotKey = slot.auction.itemKey || '__LOT__';
            const matchedCard = slotKey !== '__LOT__'
              ? editableCards.find(item => item.id === slotKey) ?? editableCards[index]
              : undefined;
            const isMultiSlot = auctionSlots.length > 1;
            return (
              <MarketAuctionPanel
                key={slotKey}
                listingId={listing.id}
                itemKey={slotKey}
                itemTitle={isMultiSlot ? matchedCard?.card.name : undefined}
                initialAuction={slot.auction}
                initialBids={slot.bids}
                initialWatchers={index === 0 ? auctionWatchers : []}
                currency={listing.currency}
                isOwner={ownerView}
                currentUserId={currentUserId}
                locale={language}
                enableStickyFooter={!isMultiSlot || index === 0}
                onCheckoutWinner={() => {
                  const orderItems = isMultiSlot && matchedCard
                    ? [{ printingId: matchedCard.id, quantity: matchedCard.quantity }]
                    : editableCards.map(item => ({ printingId: item.id, quantity: item.quantity }));
                  const query = new URLSearchParams({ listing: listing.id, items: JSON.stringify(orderItems) });
                  router.push(`/checkout/market?${query.toString()}`);
                }}
              />
            );
          })}

          <MarketListingItems
              items={editableCards}
              currency={listing.currency}
              listingType={listing.type === 'WTB' ? 'WTB' : 'WTS'}
              listingId={listing.id}
              listingInfo={{seller:listing.seller,city:listing.city,expiresAt:listing.expiresAt??undefined}}
              listingTitle={listingTitle}
              listingAmount={formatMoney(listingAmount, listing.currency)}
              negotiable={listingNegotiable}
              readOnly={ownerView||isExpired||listing.type==='WTA'}
              previewOnly={counterpartyPreview}
              canManageListing={canEditListing}
              reordering={reorderingCards}
              onItemsAdded={setEditableCards}
              onReorder={next=>void saveCardOrder(next)}
              canEditPrices={canEditListing&&editableCards.length>1}
              onPriceSaved={(index,unitAmount)=>{setEditableCards(current=>current.map((item,currentIndex)=>currentIndex===index?{...item,unitAmount}:item));setListingAmount(current=>current+(unitAmount-editableCards[index].unitAmount)*editableCards[index].quantity)}}
            />
        </section>
      </article>
    </main>
  );
}
