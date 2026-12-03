'use client';

import {useCallback,useEffect,useState} from 'react';
import LocalizedAnchor from '@/components/ui/localized-link';
import {formatMoney} from '@/packages/domain';
import {ClockIcon as Clock,DownloadSimpleIcon as Download,ArrowSquareOutIcon as ExternalLink,SpinnerGapIcon as Spinner} from '@phosphor-icons/react';

function BrandLogoImg({src,alt,height}:{src:string;alt:string;height:number}){
  return (
    <span
      style={{
        display:'inline-flex',
        alignItems:'center',
        justifyContent:'center',
        height,
        padding:'2px 6px',
        borderRadius:6,
        background:'#ffffff',
        border:'1px solid rgba(23,25,30,0.08)',
      }}
    >
      <img src={src} alt={alt} style={{height:Math.max(12,height-6),width:'auto',display:'block',objectFit:'contain'}}/>
    </span>
  );
}

function QrisLogo({height=22}:{height?:number}){
  return <img src="/brand/payments/qris.svg" alt="QRIS" style={{height,width:'auto',display:'block',objectFit:'contain'}}/>;
}

function ShopeePayIcon({height=24}:{height?:number}){
  return <BrandLogoImg src="/brand/payments/shopeepay.svg" alt="ShopeePay" height={height}/>;
}

function DanaIcon({height=24}:{height?:number}){
  return <BrandLogoImg src="/brand/payments/dana.svg" alt="DANA" height={height}/>;
}

function OvoIcon({height=24}:{height?:number}){
  return <BrandLogoImg src="/brand/payments/ovo.svg" alt="OVO" height={height}/>;
}

function GopayIcon({height=24}:{height?:number}){
  return <BrandLogoImg src="/brand/payments/gopay.svg" alt="GoPay" height={height}/>;
}

export function VivreQrisCard({
  orderId,
  qrImageUrl,
  amount,
  currency='IDR',
  locale='EN',
  compact=false,
  nmid='ID1024324216828',
}:{
  orderId:string;
  qrImageUrl:string;
  amount:number;
  currency?:string;
  locale?:'EN'|'ID';
  compact?:boolean;
  nmid?:string;
}){
  const isId=locale==='ID';
  const t=(en:string,idText:string)=>isId?idText:en;
  const [imageFailed,setImageFailed]=useState(false);
  const [imageVersion,setImageVersion]=useState(0);
  const [downloading,setDownloading]=useState(false);

  const downloadCard=useCallback(async()=>{
    if(downloading)return;
    const rawUrl=`/api/checkout/order/${encodeURIComponent(orderId)}/qris`;
    setDownloading(true);
    try{
      const response=await fetch(rawUrl,{cache:'no-store'});
      if(!response.ok)throw new Error('qr fetch failed');
      const blob=await response.blob();
      const bitmapUrl=URL.createObjectURL(blob);
      try{
        const loadImage=(src:string)=>new Promise<HTMLImageElement>((resolve,reject)=>{
          const img=new Image();
          img.onload=()=>resolve(img);
          img.onerror=()=>reject(new Error('image decode failed'));
          img.src=src;
        });
        const [qrImg,compassImg]=await Promise.all([
          loadImage(bitmapUrl),
          loadImage('/brand/vivreplay-compass-96.webp').catch(()=>null),
        ]);
        const w=720;
        const h=1360;
        const canvas=document.createElement('canvas');
        canvas.width=w;
        canvas.height=h;
        const ctx=canvas.getContext('2d');
        if(!ctx)throw new Error('no canvas');

        const roundRectPath=(x:number,y:number,rw:number,rh:number,r:number)=>{
          ctx.beginPath();
          ctx.moveTo(x+r,y);
          ctx.lineTo(x+rw-r,y);
          ctx.quadraticCurveTo(x+rw,y,x+rw,y+r);
          ctx.lineTo(x+rw,y+rh-r);
          ctx.quadraticCurveTo(x+rw,y+rh,x+rw-r,y+rh);
          ctx.lineTo(x+r,y+rh);
          ctx.quadraticCurveTo(x,y+rh,x,y+rh-r);
          ctx.lineTo(x,y+r);
          ctx.quadraticCurveTo(x,y,x+r,y);
          ctx.closePath();
        };

        // Outer Placard Frame: VivrePlay Navy-to-Gold Gradient
        const grad=ctx.createLinearGradient(0,0,w*0.35,h);
        grad.addColorStop(0,'#08111d');
        grad.addColorStop(0.55,'#13263c');
        grad.addColorStop(1,'#d8a63b');
        roundRectPath(0,0,w,h,48);
        ctx.fillStyle=grad;
        ctx.fill();

        // Inner Placard Card: Crisp Solid White
        const pad=26;
        roundRectPath(pad,pad,w-pad*2,h-pad*2,34);
        ctx.fillStyle='#ffffff';
        ctx.fill();

        // Header: QRIS Logo on Left
        const qx=72;
        const qy=76;
        ctx.strokeStyle='#17191e';
        ctx.lineWidth=4.5;
        ctx.beginPath();
        ctx.moveTo(qx,qy+16);ctx.lineTo(qx,qy);ctx.lineTo(qx+16,qy);
        ctx.moveTo(qx+120,qy+32);ctx.lineTo(qx+120,qy+48);ctx.lineTo(qx+104,qy+48);
        ctx.stroke();
        ctx.textAlign='center';
        ctx.fillStyle='#17191e';
        ctx.font='900 32px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText('QRIS',qx+60,qy+36);

        // Header: VivrePlay Compass Logo + Wordmark on Right
        const vx=w-72;
        ctx.textAlign='right';
        ctx.fillStyle='#17191e';
        ctx.font='800 34px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText('VivrePlay',vx,qy+36);
        if(compassImg){
          ctx.drawImage(compassImg,vx-195,qy+2,42,42);
        }

        // Title: Scan to Pay / Pindai untuk Membayar (Deep Navy)
        ctx.textAlign='center';
        ctx.fillStyle='#0e1b2a';
        ctx.font='800 44px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText(isId?'Pindai untuk Membayar':'Scan to Pay',w/2,185);

        // Center QR Code
        const qrSize=480;
        const qrX=(w-qrSize)/2;
        const qrY=230;
        ctx.fillStyle='#ffffff';
        ctx.fillRect(qrX,qrY,qrSize,qrSize);
        ctx.drawImage(qrImg,qrX,qrY,qrSize,qrSize);

        // NMID line
        ctx.fillStyle='#2d3139';
        ctx.font='600 24px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText(`NMID: ${nmid}`,w/2,760);

        // "QR Code accepted in"
        ctx.fillStyle='#17191e';
        ctx.font='700 27px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText(isId?'QR Code diterima di':'QR Code accepted in',w/2,828);

        // 4 Official Wallet Badges
        const badgeY=875;
        const badgeH=52;
        const badgeGap=16;
        const spW=142;
        const dnW=120;
        const ovW=96;
        const gpW=120;
        const totalW=spW+dnW+ovW+gpW+badgeGap*3;
        let bx=(w-totalW)/2;

        // 1. ShopeePay
        roundRectPath(bx,badgeY,spW,badgeH,12);
        ctx.fillStyle='#ee4d2d';
        ctx.fill();
        roundRectPath(bx+14,badgeY+15,22,22,4);
        ctx.fillStyle='#ffffff';
        ctx.fill();
        ctx.strokeStyle='#ffffff';
        ctx.lineWidth=2.4;
        ctx.beginPath();
        ctx.arc(bx+25,badgeY+15,5.5,Math.PI,0);
        ctx.stroke();
        ctx.textAlign='center';
        ctx.fillStyle='#ee4d2d';
        ctx.font='900 15px system-ui,-apple-system,sans-serif';
        ctx.fillText('S',bx+25,badgeY+31);
        ctx.textAlign='left';
        ctx.fillStyle='#ffffff';
        ctx.font='800 16px system-ui,-apple-system,sans-serif';
        ctx.fillText('ShopeePay',bx+43,badgeY+32);
        bx+=spW+badgeGap;

        // 2. DANA
        roundRectPath(bx,badgeY,dnW,badgeH,12);
        ctx.fillStyle='#118eea';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx+25,badgeY+badgeH/2,11,0,Math.PI*2);
        ctx.fillStyle='#ffffff';
        ctx.fill();
        ctx.fillStyle='#118eea';
        ctx.fillRect(bx+19,badgeY+23,12,6);
        ctx.textAlign='left';
        ctx.fillStyle='#ffffff';
        ctx.font='900 20px system-ui,-apple-system,sans-serif';
        ctx.fillText('DANA',bx+44,badgeY+33);
        bx+=dnW+badgeGap;

        // 3. OVO
        roundRectPath(bx,badgeY,ovW,badgeH,12);
        ctx.fillStyle='#4c3494';
        ctx.fill();
        ctx.textAlign='center';
        ctx.fillStyle='#ffffff';
        ctx.font='900 24px system-ui,-apple-system,sans-serif';
        ctx.fillText('OVO',bx+ovW/2,badgeY+34);
        bx+=ovW+badgeGap;

        // 4. GoPay
        roundRectPath(bx,badgeY,gpW,badgeH,12);
        ctx.fillStyle='#00aa13';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx+24,badgeY+badgeH/2,10,0,Math.PI*2);
        ctx.strokeStyle='#ffffff';
        ctx.lineWidth=3.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx+24,badgeY+badgeH/2,3.6,0,Math.PI*2);
        ctx.fillStyle='#ffffff';
        ctx.fill();
        ctx.textAlign='left';
        ctx.fillStyle='#ffffff';
        ctx.font='800 19px system-ui,-apple-system,sans-serif';
        ctx.fillText('gopay',bx+42,badgeY+32);
        ctx.textAlign='center';

        // "and other platforms that support QRIS"
        ctx.fillStyle='#4b5563';
        ctx.font='500 22px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText(isId?'dan aplikasi pembayaran lain yang mendukung QRIS':'and other platforms that support QRIS',w/2,985);

        // Prominent Amount Due Pill
        if(amount>0){
          const amountBoxW=540;
          const amountBoxH=92;
          const amountBoxX=(w-amountBoxW)/2;
          const amountBoxY=1045;
          roundRectPath(amountBoxX,amountBoxY,amountBoxW,amountBoxH,18);
          ctx.fillStyle='#fbf6ea';
          ctx.fill();
          ctx.strokeStyle='#e6cf99';
          ctx.lineWidth=2;
          ctx.stroke();

          ctx.fillStyle='#6e5c33';
          ctx.font='600 21px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
          ctx.fillText(isId?'Total pembayaran:':'Amount due:',w/2,amountBoxY+36);

          ctx.fillStyle='#0e1b2a';
          ctx.font='800 34px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
          ctx.fillText(formatMoney(amount,currency),w/2,amountBoxY+74);
        }

        // VivrePlay footer note
        ctx.fillStyle='#8a8175';
        ctx.font='500 17px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
        ctx.fillText('VivrePlay Verified Payment Code',w/2,h-58);

        const pngBlob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(new Error('toBlob failed')),'image/png'));
        const downloadUrl=URL.createObjectURL(pngBlob);
        const link=document.createElement('a');
        link.href=downloadUrl;
        link.download=`VivrePlay-QRIS-${orderId.slice(0,8)}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(()=>URL.revokeObjectURL(downloadUrl),4000);
      }finally{
        URL.revokeObjectURL(bitmapUrl);
      }
    }catch{
      window.location.assign(`${rawUrl}?download=1`);
    }finally{
      setDownloading(false);
    }
  },[orderId,amount,currency,isId,downloading,nmid]);

  const imgSrc=imageVersion>0?`${qrImageUrl}${qrImageUrl.includes('?')?'&':'?'}refresh=${imageVersion}`:qrImageUrl;

  return (
    <div className={`checkout-qris-code${compact?' is-compact':''}`}>
      {imageFailed ? (
        <div className="checkout-qris-fallback" role="status">
          <span>{t('QR code did not load.','Kode QR tidak dapat dimuat.')}</span>
          <button type="button" className="checkout-qris-retry" onClick={()=>{setImageFailed(false);setImageVersion(Date.now())}}>{t('Try again','Coba lagi')}</button>
          <div className="checkout-qris-actions">
            <LocalizedAnchor className="button secondary checkout-qris-open-btn" href={`/api/checkout/order/${encodeURIComponent(orderId)}/qris?open=1`} target="_blank" rel="noreferrer">
              <span>{t('Open full-size QR','Buka QR ukuran penuh')}</span>
              <ExternalLink size={14}/>
            </LocalizedAnchor>
            <button type="button" className="button checkout-qris-download-btn" disabled={downloading} onClick={()=>void downloadCard()}>
              {downloading?<Spinner size={15} className="spinner-icon"/>:<Download size={15}/>}
              <span>{downloading?t('Preparing…','Menyiapkan…'):t('Download QRIS','Unduh QRIS')}</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="checkout-qris-frame">
            <div className="checkout-qris-card">
              <div className="checkout-qris-brand-row">
                <QrisLogo height={compact?18:22}/>
                <span className="checkout-qris-brand">
                  <img src="/brand/vivreplay-compass-96.webp" alt="VivrePlay" width={compact?18:22} height={compact?18:22}/>
                  <span>VivrePlay</span>
                </span>
              </div>
              <strong className="checkout-qris-headline">{t('Scan to Pay','Pindai untuk Membayar')}</strong>
              <div className="checkout-qris-qr-box">
                <img src={imgSrc} alt={t('QRIS payment code','Kode pembayaran QRIS')} referrerPolicy="no-referrer" onError={()=>setImageFailed(true)}/>
              </div>
              <div className="checkout-qris-nmid">
                <span>NMID: {nmid}</span>
              </div>
              <div className="checkout-qris-accepted">
                <span>{t('QR Code accepted in','QR Code diterima di')}</span>
                <div className="checkout-qris-wallets" role="group" aria-label={t('Supported e-wallets','Dompet digital yang didukung')}>
                  <ShopeePayIcon height={compact?22:25}/>
                  <DanaIcon height={compact?22:25}/>
                  <OvoIcon height={compact?22:25}/>
                  <GopayIcon height={compact?22:25}/>
                </div>
                <small className="checkout-qris-wallets-note">{t('and other platforms that support QRIS','dan aplikasi pembayaran lain yang mendukung QRIS')}</small>
              </div>
              {amount>0&&(
                <div className="checkout-qris-amount">
                  <span>{t('Amount due','Total pembayaran')}</span>
                  <strong>{formatMoney(amount,currency)}</strong>
                </div>
              )}
            </div>
          </div>
          <div className="checkout-qris-actions">
            <button type="button" className="button primary checkout-qris-download-btn" disabled={downloading} onClick={()=>void downloadCard()}>
              {downloading?<Spinner size={16} className="spinner-icon"/>:<Download size={16}/>}
              <span>{downloading?t('Preparing QRIS…','Menyiapkan QRIS…'):t('Download QRIS','Unduh QRIS')}</span>
            </button>
            <LocalizedAnchor className="button secondary checkout-qris-open-btn" href={`/api/checkout/order/${encodeURIComponent(orderId)}/qris?open=1`} target="_blank" rel="noreferrer">
              <span>{t('Open full-size QR','Buka QR ukuran penuh')}</span>
              <ExternalLink size={14}/>
            </LocalizedAnchor>
          </div>
        </>
      )}
    </div>
  );
}

export function VivrePaymentDetailsSkeleton({label}:{label:string}){
  return (
    <div className="vivre-payment-details-skeleton" role="status" aria-live="polite" aria-busy="true">
      <div className="vivre-payment-details-skeleton-head">
        <span className="checkout-payment-skeleton-icon" aria-hidden="true"/>
        <span className="checkout-payment-skeleton-lines" aria-hidden="true">
          <i className="is-title"/>
          <i className="is-sub"/>
        </span>
      </div>
      <div className="vivre-payment-details-skeleton-qr" aria-hidden="true"/>
      <span className="checkout-payment-skeleton-caption">{label}</span>
    </div>
  );
}

export function VivrePaymentCountdown({deadline,locale='EN'}:{deadline?:string|null;locale?:'EN'|'ID'}){
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    if(!deadline)return;
    setNow(Date.now());
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return()=>window.clearInterval(timer);
  },[deadline]);
  if(!deadline)return null;
  const targetMs=new Date(deadline.includes('T')?deadline:`${deadline.replace(' ','T')}Z`).getTime();
  if(!Number.isFinite(targetMs))return null;
  const secondsLeft=Math.max(0,Math.floor((targetMs-now)/1000));
  const label=secondsLeft>=86400?`${Math.floor(secondsLeft/86400)}d ${String(Math.floor(secondsLeft%86400/3600)).padStart(2,'0')}:${String(Math.floor(secondsLeft%3600/60)).padStart(2,'0')}:${String(secondsLeft%60).padStart(2,'0')}`:secondsLeft>=3600?`${String(Math.floor(secondsLeft/3600)).padStart(2,'0')}:${String(Math.floor(secondsLeft%3600/60)).padStart(2,'0')}:${String(secondsLeft%60).padStart(2,'0')}`:`${String(Math.floor(secondsLeft/60)).padStart(2,'0')}:${String(secondsLeft%60).padStart(2,'0')}`;
  const title=locale==='ID'?'Sisa waktu':'Time left';
  return <time className={`checkout-payment-countdown${secondsLeft<300?' is-urgent':''}`} aria-label={`${title}: ${label}`}><Clock size={14}/><span>{title}</span><strong>{label}</strong></time>;
}
