'use client';

import {formatMoney} from '@/packages/domain';
import Image from 'next/image';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {estimateXenithFee} from '@/lib/market/xenith-fees';
import {BankIcon as Bank,CheckIcon as Check,CreditCardIcon as CreditCard,HourglassIcon as PayLater,QrCodeIcon as QrCode,StorefrontIcon as Storefront,WalletIcon as Wallet} from '@phosphor-icons/react';

export type PaymentMethod='va'|'cstore'|'qris'|'cc'|'paylater'|'ewallet';
export type PaymentOption={method:PaymentMethod;channel:string;name:string;logo:string;fee:number;feeType:'FLAT'|'PERCENT';additionalFee:number;available?:boolean;unavailableReason?:'temporarily_unavailable'};

export const defaultPaymentOptions:PaymentOption[]=[];

export function estimatePaymentFee(option:PaymentOption|undefined,amount:number){
  return estimateXenithFee(option,amount);
}

export function preferredPaymentOption(options:PaymentOption[]){
  const available=options.filter(option=>option.available!==false);
  return available.find(option=>option.method==='qris')??available[0];
}

export function paymentMethodLabel(method:PaymentMethod,locale:'EN'|'ID'){
  const labels:{[key in PaymentMethod]:string}={va:'Virtual account',cstore:locale==='ID'?'Gerai pembayaran':'Convenience store',qris:'QRIS',cc:locale==='ID'?'Kartu kredit atau debit':'Credit or debit card',paylater:locale==='ID'?'Bayar nanti':'Pay later',ewallet:locale==='ID'?'Dompet digital':'E-wallet'};
  return labels[method];
}

export function paymentInstrumentLabel(method:string|null,name:string|null,locale:'EN'|'ID'){
  if(method==='cc')return paymentMethodLabel('cc',locale);
  if(method==='qris')return paymentMethodLabel('qris',locale);
  if(name&&name.trim()&&name.trim().toLowerCase()!=='sprint'&&!/ipaymu/i.test(name))return name.trim();
  if(method&&['va','cstore','qris','paylater','ewallet'].includes(method))return paymentMethodLabel(method as PaymentMethod,locale);
  return locale==='ID'?'Metode pembayaran':'Payment method';
}

function PaymentMethodIcon({method}:{method:PaymentMethod}){
  const props={size:19,weight:'regular' as const,'aria-hidden':true as const};
  if(method==='qris')return <QrCode {...props}/>;
  if(method==='va')return <Bank {...props}/>;
  if(method==='cc')return <CreditCard {...props}/>;
  if(method==='ewallet')return <Wallet {...props}/>;
  if(method==='paylater')return <PayLater {...props}/>;
  return <Storefront {...props}/>;
}

function MethodMarks({method,options}:{method:PaymentMethod;options:PaymentOption[]}){
  const marks=options.filter(option=>option.logo).slice(0,3);
  if(!marks.length&&method==='qris'){
    return <span className="checkout-payment-method-mark is-brand-logo"><img src="/brand/payments/qris.svg" alt="QRIS" width={36} height={24}/></span>;
  }
  if(!marks.length)return <span className="checkout-payment-method-mark"><PaymentMethodIcon method={method}/></span>;
  return <span className="checkout-payment-method-marks" aria-hidden="true">
    {marks.map(option=><span className="checkout-payment-method-mark" key={option.channel}><Image src={option.logo} alt="" width={48} height={48} unoptimized onError={event=>{event.currentTarget.hidden=true}}/></span>)}
    {options.length>marks.length&&<span className="checkout-payment-method-more">+{options.length-marks.length}</span>}
  </span>;
}

export function MarketPaymentMethodPicker({locale='EN',options=defaultPaymentOptions,amount,selectedMethod,selectedChannel,onChange,unavailableReason,layout='grid',loading=false}:{locale?:'EN'|'ID';options?:PaymentOption[];amount:number;selectedMethod:PaymentMethod;selectedChannel:string;onChange:(method:PaymentMethod,channel:string)=>void;unavailableReason?:'not_configured'|'provider_unavailable'|'settings_unavailable'|'no_active_channels'|'all_disabled'|'ready';layout?:'grid'|'compact';loading?:boolean}){
  const t=(en:string,id:string)=>locale==='ID'?id:en;
  const methodOrder:PaymentMethod[]=['qris','va','ewallet','cc','paylater','cstore'];
  const activeOptions=options.filter(option=>option.available!==false);
  const singleOption=activeOptions.length===1&&options.length===1?activeOptions[0]:undefined;
  const orderedMethods=[...new Set(options.map(option=>option.method))].sort((a,b)=>methodOrder.indexOf(a)-methodOrder.indexOf(b));
  const selectedOption=options.find(option=>option.method===selectedMethod&&option.channel===selectedChannel&&option.available!==false);
  const fee=estimatePaymentFee(selectedOption,amount);
  if(!loading&&singleOption){
    const singleFee=estimatePaymentFee(singleOption,amount);
    const isQris=singleOption.method==='qris';
    const isFree=isQris||singleFee===0;
    const singleLogo=singleOption.logo||(isQris?'/brand/payments/qris.svg':'');
    return <section className={`checkout-payment-methods checkout-payment-methods-single${layout==='compact'?' is-compact':''}`} aria-labelledby="checkout-payment-method-title">
      <h2 id="checkout-payment-method-title">{t('Payment method','Metode pembayaran')}</h2>
      <div className="checkout-payment-single">
        <span className={`checkout-payment-method-mark${singleLogo?' is-brand-logo':''}`}>
          {singleLogo?<img src={singleLogo} alt="" width={36} height={24} onError={event=>{event.currentTarget.hidden=true}}/>:<PaymentMethodIcon method={singleOption.method}/>}
        </span>
        <span className="checkout-payment-method-copy">
          <span className="checkout-payment-single-head">
            <strong>{paymentMethodLabel(singleOption.method,locale)}</strong>
            <span className={`checkout-payment-single-badge${isFree?' is-free':''}`}>
              {isFree?t('No fee','Tanpa biaya'):`+${formatMoney(singleFee,'IDR')}`}
            </span>
          </span>
          {isQris?(
            <span className="checkout-payment-qris-wallets" aria-label={t('Supported QRIS wallets: GoPay, OVO, DANA, ShopeePay, and mobile banking','Dompet QRIS yang didukung: GoPay, OVO, DANA, ShopeePay, dan mobile banking')}>
              <span className="checkout-payment-wallet-pill"><img src="/brand/payments/gopay.svg" alt="GoPay" height={12}/></span>
              <span className="checkout-payment-wallet-pill"><img src="/brand/payments/ovo.svg" alt="OVO" height={11}/></span>
              <span className="checkout-payment-wallet-pill"><img src="/brand/payments/dana.svg" alt="DANA" height={12}/></span>
              <span className="checkout-payment-wallet-pill"><img src="/brand/payments/shopeepay.svg" alt="ShopeePay" height={12}/></span>
              <small>+ {t('Mobile Banking','Mobile Banking')}</small>
            </span>
          ):(
            <small>{t('Instant confirmation','Konfirmasi instan')}</small>
          )}
        </span>
        <span className="checkout-payment-single-check" aria-hidden="true"><Check size={13} weight="bold"/></span>
      </div>
    </section>;
  }
  return <section className={`checkout-payment-methods${layout==='compact'?' is-compact':''}`} aria-labelledby="checkout-payment-method-title">
    <h2 id="checkout-payment-method-title">{t('Payment method','Metode pembayaran')}</h2>
    {loading?<div className={`checkout-payment-method-loading${layout==='compact'?' is-compact':''}`} aria-busy="true" role="status" aria-label={t('Loading payment methods','Memuat metode pembayaran')}>
      <div className="checkout-payment-skeleton-card">
        <span className="checkout-payment-skeleton-icon" aria-hidden="true"/>
        <span className="checkout-payment-skeleton-lines" aria-hidden="true">
          <i className="is-title"/>
          <i className="is-sub"/>
        </span>
        <span className="checkout-payment-skeleton-pill" aria-hidden="true"/>
      </div>
      <span className="checkout-payment-skeleton-caption">{t('Loading payment methods…','Memuat metode pembayaran…')}</span>
    </div>:orderedMethods.length===0?<p className="checkout-payment-method-empty" role="status">{unavailableReason==='provider_unavailable'||unavailableReason==='settings_unavailable'?t('Payment options could not be loaded. Please try again later.','Opsi pembayaran tidak dapat dimuat. Silakan coba lagi nanti.'):unavailableReason==='all_disabled'?t('Payment methods are turned off right now. Please try again later.','Metode pembayaran sedang dinonaktifkan. Silakan coba lagi nanti.'):unavailableReason==='no_active_channels'?t('No payment methods are available for this checkout right now.','Belum ada metode pembayaran untuk checkout ini.'):t('Payment methods are unavailable right now. Please try again shortly.','Metode pembayaran belum tersedia. Silakan coba lagi sebentar.')}</p>:layout==='compact'?null:<div className="checkout-payment-method-grid">{orderedMethods.map(method=>{
      const methodOptions=options.filter(option=>option.method===method);
      const activeMethodOptions=methodOptions.filter(option=>option.available!==false);
      const first=activeMethodOptions[0];
      const selected=selectedMethod===method;
      return <button type="button" key={method} className={`checkout-payment-method${selected?' is-selected':''}${first?'':' is-unavailable'}`} aria-pressed={selected} disabled={!first} onClick={()=>first&&onChange(method,first.channel)}>
        <MethodMarks method={method} options={activeMethodOptions}/>
        <span className="checkout-payment-method-copy"><strong>{paymentMethodLabel(method,locale)}</strong><small>{first?t(`${activeMethodOptions.length} available`,`${activeMethodOptions.length} tersedia`):t('Temporarily unavailable','Tidak tersedia sementara')}</small></span>
      </button>;
    })}</div>}
    {!loading&&layout==='compact'&&orderedMethods.length>0?<Select value={`${selectedMethod}:${selectedChannel}`} onValueChange={value=>{const option=options.find(item=>`${item.method}:${item.channel}`===value);if(option&&option.available!==false)onChange(option.method,option.channel)}}>
      <SelectTrigger className="checkout-payment-compact-trigger"><SelectValue/></SelectTrigger>
      <SelectContent position="popper" align="start" className="checkout-payment-compact-options">{options.map(option=><SelectItem disabled={option.available===false} key={`${option.method}:${option.channel}`} value={`${option.method}:${option.channel}`} textValue={`${option.name}, ${paymentMethodLabel(option.method,locale)}`}><span className={`checkout-payment-compact-option${option.available===false?' is-unavailable':''}`}>{option.logo?<span className="checkout-payment-compact-logo"><Image src={option.logo} alt="" width={40} height={32} unoptimized onError={event=>{event.currentTarget.hidden=true}}/></span>:<PaymentMethodIcon method={option.method}/>}<span><strong>{option.name}</strong><small>{option.available===false?t('Temporarily unavailable','Tidak tersedia sementara'):paymentMethodLabel(option.method,locale)}</small></span></span></SelectItem>)}</SelectContent>
    </Select>:!loading&&selectedOption&&options.filter(option=>option.method===selectedMethod).length>1?<div className="checkout-payment-channel-grid" aria-label={paymentMethodLabel(selectedMethod,locale)}>{options.filter(option=>option.method===selectedMethod).map(option=><button type="button" key={`${option.method}:${option.channel}`} className={`checkout-payment-channel${selectedChannel===option.channel?' is-selected':''}${option.available===false?' is-unavailable':''}`} aria-pressed={selectedChannel===option.channel} disabled={option.available===false} onClick={()=>onChange(option.method,option.channel)}>{option.logo?<Image src={option.logo} alt="" width={50} height={40} unoptimized onError={event=>{event.currentTarget.hidden=true}}/>:<PaymentMethodIcon method={option.method}/>}<span>{option.name}{option.available===false&&<small>{t('Temporarily unavailable','Tidak tersedia sementara')}</small>}</span></button>)}</div>:null}
    {!loading&&selectedOption&&(selectedMethod==='qris'?<p className="checkout-payment-estimate is-no-fee">{t('No extra payment fee','Tidak ada biaya pembayaran tambahan')}</p>:<p className="checkout-payment-estimate">{layout==='compact'?t(`Est. fee: ${formatMoney(fee,'IDR')}`,`Estimasi biaya: ${formatMoney(fee,'IDR')}`):t(`Estimated payment fee: ${formatMoney(fee,'IDR')}. Final fees are shown before you pay.`,`Perkiraan biaya pembayaran: ${formatMoney(fee,'IDR')}. Biaya akhir ditampilkan sebelum pembayaran.`)}</p>)}
  </section>;
}
