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
        const [qrImg,compassImg,qrisImg,shopeePayImg,danaImg,ovoImg,gopayImg]=await Promise.all([
          loadImage(bitmapUrl),
          loadImage('/brand/vivreplay-compass-96.webp').catch(()=>null),
          loadImage('/brand/payments/qris.svg').catch(()=>null),
          loadImage('/brand/payments/shopeepay.svg').catch(()=>null),
          loadImage('/brand/payments/dana.svg').catch(()=>null),
          loadImage('/brand/payments/ovo.svg').catch(()=>null),
          loadImage('/brand/payments/gopay.svg').catch(()=>null),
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
        if(qrisImg){
          const qrisH=44;
          const qrisW=Math.round((qrisImg.naturalWidth||80)/(qrisImg.naturalHeight||30)*qrisH);
          ctx.drawImage(qrisImg,qx,qy+2,qrisW,qrisH);
        }else{
          ctx.textAlign='left';
          ctx.fillStyle='#17191e';
          ctx.font='900 32px system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif';
          ctx.fillText('QRIS',qx,qy+36);
        }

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

        // 4 Official Wallet Badges (matching popup SVG logos)
        const badgeY=875;
        const badgeH=50;
        const badgeGap=14;
        const walletPills=[
          {img:shopeePayImg,label:'ShopeePay',w:136},
          {img:danaImg,label:'DANA',w:116},
          {img:ovoImg,label:'OVO',w:96},
          {img:gopayImg,label:'GoPay',w:116},
        ];
        const totalW=walletPills.reduce((sum,p)=>sum+p.w,0)+badgeGap*(walletPills.length-1);
        let bx=(w-totalW)/2;
        for(const pill of walletPills){
          roundRectPath(bx,badgeY,pill.w,badgeH,12);
          ctx.fillStyle='#ffffff';
          ctx.fill();
          ctx.strokeStyle='#e5e7eb';
          ctx.lineWidth=2;
          ctx.stroke();
          if(pill.img){
            const maxW=pill.w-22;
            const maxH=badgeH-18;
            const ratio=Math.min(maxW/(pill.img.naturalWidth||maxW),maxH/(pill.img.naturalHeight||maxH));
            const drawW=(pill.img.naturalWidth||maxW)*ratio;
            const drawH=(pill.img.naturalHeight||maxH)*ratio;
            ctx.drawImage(pill.img,bx+(pill.w-drawW)/2,badgeY+(badgeH-drawH)/2,drawW,drawH);
          }else{
            ctx.textAlign='center';
            ctx.fillStyle='#17191e';
            ctx.font='800 17px system-ui,-apple-system,sans-serif';
            ctx.fillText(pill.label,bx+pill.w/2,badgeY+32);
          }
          bx+=pill.w+badgeGap;
        }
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
