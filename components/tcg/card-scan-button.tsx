'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import {
  ArrowSquareOutIcon,
  ArrowsCounterClockwiseIcon,
  CameraIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckCircleIcon,
  FlashlightIcon,
  FunnelIcon,
  ImageSquareIcon,
  InfoIcon,
  SpinnerGapIcon,
  StorefrontIcon,
  TagIcon,
  XIcon,
} from '@phosphor-icons/react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {detectCardBounds} from '@/lib/card-scan-detection';
import {detectCardScanGame,parseOnePieceScanCode,parsePokemonScanCode} from '@/lib/card-scan-parser';
import {CardArt} from '@/components/tcg/card-art';
import type {Card} from '@/packages/card-data/catalog';
import {pokemonRarityLabel} from '@/lib/pokemon-rarity';

export type CardScanCandidate={id:string;game:'pokemon'|'one-piece';code:string;name:string;setCode:string;cardNumber:string;language:string;rarity:string;variant:string;imageUrl:string|null;setCardCount?:string;score?:number;confidence?:number};
type Props={game?:'pokemon'|'one-piece'|'auto';locale?:'EN'|'ID';onSelect?:(card:CardScanCandidate)=>void|Promise<void>;selectionPurpose?:'choose'|'filter';className?:string};
type NormalizedBounds={x:number;y:number;width:number;height:number};

function dataUrl(source:HTMLCanvasElement,box:{x:number;y:number;width:number;height:number},maxWidth:number,maxScale=1,enhance=false){
  const scale=Math.min(maxScale,maxWidth/Math.max(1,box.width));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(box.width*scale));
  canvas.height=Math.max(1,Math.round(box.height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:enhance});
  if(!context)return '';
  context.imageSmoothingEnabled=true;
  context.imageSmoothingQuality='high';
  context.drawImage(source,box.x,box.y,box.width,box.height,0,0,canvas.width,canvas.height);
  if(enhance){
    const image=context.getImageData(0,0,canvas.width,canvas.height);
    for(let index=0;index<image.data.length;index+=4){
      const gray=image.data[index]*.299+image.data[index+1]*.587+image.data[index+2]*.114;
      const contrast=Math.max(0,Math.min(255,(gray-128)*1.45+128));
      image.data[index]=contrast;image.data[index+1]=contrast;image.data[index+2]=contrast;
    }
    context.putImageData(image,0,0);
  }
  const url=canvas.toDataURL('image/jpeg',.88);
  canvas.width=0;canvas.height=0;
  return url;
}

async function captureVideoFrameBlob(video:HTMLVideoElement):Promise<Blob|null>{
  const vw=video.videoWidth,vh=video.videoHeight;
  if(!vw||!vh)return null;
  const maxDim=1600;
  const scale=Math.min(1,maxDim/Math.max(vw,vh));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(vw*scale));
  canvas.height=Math.max(1,Math.round(vh*scale));
  const context=canvas.getContext('2d');
  if(!context)return null;
  context.imageSmoothingEnabled=true;
  context.imageSmoothingQuality='high';
  context.drawImage(video,0,0,canvas.width,canvas.height);

  return new Promise(resolve=>canvas.toBlob(blob=>{
    canvas.width=0;canvas.height=0;
    resolve(blob);
  },'image/jpeg',0.94));
}

async function loadSourceCanvas(file:Blob):Promise<{canvas:HTMLCanvasElement;width:number;height:number}>{
  const maxDim=1920;
  if(typeof createImageBitmap!=='undefined'){
    try{
      const bitmap=await createImageBitmap(file);
      const scale=Math.min(1,maxDim/Math.max(bitmap.width,bitmap.height));
      const width=Math.max(1,Math.round(bitmap.width*scale));
      const height=Math.max(1,Math.round(bitmap.height*scale));
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const context=canvas.getContext('2d');
      if(context){
        context.imageSmoothingEnabled=true;
        context.imageSmoothingQuality='high';
        context.drawImage(bitmap,0,0,width,height);
        bitmap.close();
        return {canvas,width,height};
      }
      bitmap.close();
    }catch{}
  }
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file);
    const img=new window.Image();
    img.onload=()=>{
      URL.revokeObjectURL(url);
      const scale=Math.min(1,maxDim/Math.max(img.naturalWidth,img.naturalHeight));
      const width=Math.max(1,Math.round(img.naturalWidth*scale));
      const height=Math.max(1,Math.round(img.naturalHeight*scale));
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const context=canvas.getContext('2d');
      if(!context){reject(new Error('Canvas context unavailable'));return;}
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='high';
      context.drawImage(img,0,0,width,height);
      resolve({canvas,width,height});
    };
    img.onerror=()=>{
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image'));
    };
    img.src=url;
  });
}

async function getCroppedCardBlob(file:File|Blob,bounds?:NormalizedBounds):Promise<Blob>{
  const {canvas:sourceCanvas,width,height}=await loadSourceCanvas(file);
  try{
    const box=bounds?{
      x:Math.max(0,Math.min(width-10,Math.round(bounds.x*width))),
      y:Math.max(0,Math.min(height-10,Math.round(bounds.y*height))),
      width:Math.min(width,Math.max(20,Math.round(bounds.width*width))),
      height:Math.min(height,Math.max(20,Math.round(bounds.height*height))),
    }:{x:0,y:0,width,height};
    const cropCanvas=document.createElement('canvas');
    const maxDim=800;
    const scale=Math.min(1,maxDim/Math.max(box.width,box.height));
    cropCanvas.width=Math.max(1,Math.round(box.width*scale));
    cropCanvas.height=Math.max(1,Math.round(box.height*scale));
    const context=cropCanvas.getContext('2d');
    if(!context)return file;
    context.imageSmoothingEnabled=true;
    context.imageSmoothingQuality='high';
    context.drawImage(sourceCanvas,box.x,box.y,box.width,box.height,0,0,cropCanvas.width,cropCanvas.height);
    return new Promise(resolve=>{
      cropCanvas.toBlob(blob=>{
        cropCanvas.width=0;cropCanvas.height=0;
        resolve(blob??file);
      },'image/jpeg',.90);
    });
  }finally{
    sourceCanvas.width=0;
    sourceCanvas.height=0;
  }
}

type PaddleEngine=Awaited<ReturnType<typeof import('@paddleocr/paddleocr-js').PaddleOCR.create>>;
let paddleEnginePromise:Promise<PaddleEngine>|undefined;

async function getPaddleEngine():Promise<PaddleEngine>{
  if(!paddleEnginePromise){
    paddleEnginePromise=(async()=>{
      const {PaddleOCR}=await import('@paddleocr/paddleocr-js');
      return PaddleOCR.create({
        lang:'en',ocrVersion:'PP-OCRv5',worker:false,
        ortOptions:{backend:'wasm',wasmPaths:'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/',simd:true},
      });
    })();
  }
  try{return await paddleEnginePromise}catch(error){paddleEnginePromise=undefined;throw error}
}

async function scanFooterOcr(file:Blob|File,game:Props['game'],bounds?:NormalizedBounds):Promise<CardScanCandidate[]|null>{
  try{
    const engine=await getPaddleEngine();
    const {canvas:sourceCanvas,width,height}=await loadSourceCanvas(file);
    try{
      const b=bounds?{
        x:Math.max(0,Math.min(width-10,Math.round(bounds.x*width))),
        y:Math.max(0,Math.min(height-10,Math.round(bounds.y*height))),
        width:Math.min(width,Math.max(20,Math.round(bounds.width*width))),
        height:Math.min(height,Math.max(20,Math.round(bounds.height*height))),
      }:{x:0,y:0,width,height};

      const relative=(x:number,y:number,w:number,h:number)=>({
        x:Math.max(0,Math.round(b.x+b.width*x)),
        y:Math.max(0,Math.round(b.y+b.height*y)),
        width:Math.min(width-(b.x+b.width*x),Math.round(b.width*w)),
        height:Math.min(height-(b.y+b.height*y),Math.round(b.height*h)),
      });

      const pokemonCorner=relative(0,.68,.60,.32);
      const onePieceCorner=relative(.36,.68,.64,.32);
      const footer=relative(0,.70,1,.30);

      const crops=game==='pokemon'?[pokemonCorner,footer]:game==='one-piece'?[onePieceCorner,footer]:[onePieceCorner,pokemonCorner,footer];
      const focusedUrls=crops.map((crop,idx)=>dataUrl(sourceCanvas,crop,960,2,idx>0));

      let combinedText='';
      for(const dataUri of focusedUrls){
        const res=await fetch(dataUri);
        const blob=await res.blob();
        const results=await engine.predict([blob]);
        const text=results.flatMap(result=>result.items.filter(item=>item.score>=.2).map(item=>item.text)).join('\n').trim();
        if(text){
          combinedText=combinedText?`${combinedText}\n${text}`:text;
          const parsedGame=detectCardScanGame(combinedText,game||'auto');
          if(parsedGame==='one-piece'&&parseOnePieceScanCode(combinedText)){
            break;
          }
          if(parsedGame==='pokemon'&&parsePokemonScanCode(combinedText)){
            break;
          }
        }
      }

      if(!combinedText.trim())return null;
      const response=await fetch('/api/cards/scan',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({game:game||'auto',text:combinedText})
      });
      if(!response.ok)return null;
      const result=await response.json() as {candidates?:CardScanCandidate[]};
      if(result.candidates&&result.candidates.length>0){
        return result.candidates.map(c=>({...c,cardNumber:cleanCardNumber(c.cardNumber)}));
      }
    }finally{
      sourceCanvas.width=0;sourceCanvas.height=0;
    }
  }catch(err){
    console.warn('Footer OCR scan failed:',err);
  }
  return null;
}

function cardHref(card:CardScanCandidate,locale:'EN'|'ID'){
  const path=card.game==='pokemon'?'/pokemon/cards':'/cards';
  const params=new URLSearchParams({lang:card.language});
  if(card.game==='pokemon'){
    params.set('printing',card.id);
    params.set('set',card.setCode);
    params.set('number',card.cardNumber.split('/')[0]??card.cardNumber);
  }else params.set('card',card.code);
  return `${locale==='ID'?'/id':''}${path}?${params}`;
}

function scanVariantLabel(value:string){return value.split(/\s*[|·]\s*|\s+-\s+/)[0]?.trim()||value.trim()}

function cleanCardNumber(cardNumber?:string|null):string{
  if(!cardNumber)return '';
  const trimmed=cardNumber.trim();
  if(/^CT-\d+$/i.test(trimmed))return '';
  return trimmed.replace(/^CT-\d+\s*/i,'');
}

function formatScanPrice(amount:number,currency='IDR',locale:'EN'|'ID'='EN'){
  if(currency==='IDR'||!currency){
    return new Intl.NumberFormat(locale==='ID'?'id-ID':'en-US',{
      style:'currency',currency:'IDR',maximumFractionDigits:0
    }).format(amount);
  }
  return new Intl.NumberFormat('en-US',{
    style:'currency',currency,maximumFractionDigits:currency==='JPY'?0:2
  }).format(amount);
}

function scanDisplayCard(candidate:CardScanCandidate):Card&{gameSlug:'pokemon'|'one-piece'}{
  const cleanNumber=cleanCardNumber(candidate.cardNumber);
  return {
    id:candidate.id,code:candidate.code,name:candidate.name,color:'',type:'Character',cost:0,power:0,
    rarity:candidate.rarity,art:0,effect:'',imageUrl:candidate.imageUrl??undefined,gameSlug:candidate.game,
    setCode:candidate.setCode,language:candidate.language,printingCode:cleanNumber,
    localCardNumber:cleanNumber.split('/')[0],variant:candidate.variant,
  };
}

function triggerHaptic(pattern:number|number[]){
  if(typeof navigator!=='undefined'&&'vibrate' in navigator){
    try{navigator.vibrate(pattern)}catch{}
  }
}

export function CardScanButton({game='auto',locale='EN',onSelect,selectionPurpose='choose',className}:Props){
  const [open,setOpen]=useState(false);
  const [preview,setPreview]=useState<string>();
  const [previewSize,setPreviewSize]=useState<{width:number;height:number}>();
  const [previewZoom,setPreviewZoom]=useState(1);
  const [previewPan,setPreviewPan]=useState({x:0,y:0});
  const [scanBounds,setScanBounds]=useState<NormalizedBounds>();
  const [detectedBounds,setDetectedBounds]=useState<NormalizedBounds>();
  const [cameraActive,setCameraActive]=useState(false);
  const [cameraReady,setCameraReady]=useState(false);
  const [torchAvailable,setTorchAvailable]=useState(false);
  const [torchOn,setTorchOn]=useState(false);
  const [useCameraPicker,setUseCameraPicker]=useState(false);
  const [sourceFile,setSourceFile]=useState<File>();
  const [candidates,setCandidates]=useState<CardScanCandidate[]>([]);
  const [selectedCandidateIndex,setSelectedCandidateIndex]=useState(0);
  const [marketSnapshot,setMarketSnapshot]=useState<{
    loading:boolean;
    lowestPrice?:number;
    currency?:string;
    count:number;
  }|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  const cameraInput=useRef<HTMLInputElement>(null);
  const uploadInput=useRef<HTMLInputElement>(null);
  const photoRef=useRef<HTMLDivElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null);
  const cameraStageRef=useRef<HTMLDivElement>(null);
  const cameraGuideRef=useRef<HTMLDivElement>(null);
  const cameraStream=useRef<MediaStream|null>(null);
  const cropDrag=useRef<{pointerId:number;corner:'top-left'|'top-right'|'bottom-left'|'bottom-right'|'move'|null;startX:number;startY:number;startBounds?:NormalizedBounds}>({pointerId:-1,corner:null,startX:0,startY:0});
  const panDrag=useRef<{pointerId:number;startX:number;startY:number;originX:number;originY:number}|null>(null);
  const resultTrack=useRef<HTMLDivElement>(null);
  const [resultScroll,setResultScroll]=useState<{left:boolean;right:boolean}>({left:false,right:false});
  const id=locale==='ID';

  const updateResultScroll=useCallback(()=>{
    const el=resultTrack.current;
    if(!el)return;
    setResultScroll({
      left:el.scrollLeft>6,
      right:el.scrollLeft+el.clientWidth<el.scrollWidth-6,
    });
  },[]);

  useEffect(()=>{
    if(candidates.length>1){
      const t=setTimeout(updateResultScroll,60);
      return()=>clearTimeout(t);
    }
  },[candidates.length,updateResultScroll]);

  const stopCamera=()=>{
    if(torchOn)setTorchOn(false);
    setTorchAvailable(false);
    cameraStream.current?.getTracks().forEach(track=>track.stop());
    cameraStream.current=null;
    setCameraActive(false);
    setCameraReady(false);
  };

  const toggleTorch=async()=>{
    const track=cameraStream.current?.getVideoTracks()[0];
    if(!track)return;
    try{
      const next=!torchOn;
      await track.applyConstraints({advanced:[{torch:next} as unknown as MediaTrackConstraintSet]});
      setTorchOn(next);
    }catch(err){
      console.warn('Torch toggle failed',err);
    }
  };

  const getCameraGuideBounds=():NormalizedBounds|undefined=>{
    const video=videoRef.current,guide=cameraGuideRef.current;
    if(!video||!guide||!video.videoWidth||!video.videoHeight)return;
    const videoRect=video.getBoundingClientRect(),guideRect=guide.getBoundingClientRect();
    if(!videoRect.width||!videoRect.height)return;
    const scale=Math.max(videoRect.width/video.videoWidth,videoRect.height/video.videoHeight);
    const contentWidth=video.videoWidth*scale,contentHeight=video.videoHeight*scale;
    const contentLeft=videoRect.left+(videoRect.width-contentWidth)/2,contentTop=videoRect.top+(videoRect.height-contentHeight)/2;
    const left=Math.max(contentLeft,guideRect.left),top=Math.max(contentTop,guideRect.top);
    const right=Math.min(contentLeft+contentWidth,guideRect.right),bottom=Math.min(contentTop+contentHeight,guideRect.bottom);
    if(right<=left||bottom<=top||contentWidth<=0||contentHeight<=0)return;

    const rawX=(left-contentLeft)/contentWidth,rawY=(top-contentTop)/contentHeight;
    const rawW=(right-left)/contentWidth,rawH=(bottom-top)/contentHeight;
    const padX=rawW*0.04,padY=rawH*0.04;
    const normX=Math.max(0,rawX-padX),normY=Math.max(0,rawY-padY);
    return{
      x:normX,
      y:normY,
      width:Math.min(1-normX,rawW+padX*2),
      height:Math.min(1-normY,rawH+padY*2),
    };
  };

  useEffect(()=>()=>cameraStream.current?.getTracks().forEach(track=>track.stop()),[]);
  useEffect(()=>{
    if(!cameraActive||!videoRef.current||!cameraStream.current)return;
    videoRef.current.srcObject=cameraStream.current;
    void videoRef.current.play().catch(()=>{});
  },[cameraActive]);

  const startCamera=async()=>{
    if(useCameraPicker||!navigator.mediaDevices?.getUserMedia){cameraInput.current?.click();return;}
    setError('');
    try{
      cameraStream.current=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:30}},
        audio:false,
      });
      const cameraTrack=cameraStream.current.getVideoTracks()[0];
      const cameraCapabilities=cameraTrack?.getCapabilities() as (MediaTrackCapabilities&{focusMode?:string[];torch?:boolean})|undefined;
      if(cameraTrack&&cameraCapabilities?.focusMode?.includes('continuous')){
        try{await cameraTrack.applyConstraints({advanced:[{focusMode:'continuous'}] as unknown as MediaTrackConstraintSet[]})}catch{}
      }
      setTorchAvailable(Boolean(cameraCapabilities?.torch));
      setTorchOn(false);
      setPreview(undefined);
      setPreviewSize(undefined);
      setCandidates([]);
      setSelectedCandidateIndex(0);
      setCameraActive(true);
    }catch{
      setUseCameraPicker(true);
      setError(id?'Kamera langsung tidak tersedia. Tekan Buka kamera atau pilih gambar.':'Live camera is unavailable. Open camera or choose an image.');
    }
  };

  const close=(next:boolean)=>{
    setOpen(next);
    if(!next){
      stopCamera();
      setPreview(undefined);
      setPreviewSize(undefined);
      setPreviewZoom(1);
      setPreviewPan({x:0,y:0});
      setScanBounds(undefined);
      setDetectedBounds(undefined);
      setSourceFile(undefined);
      setCandidates([]);
      setSelectedCandidateIndex(0);
      setMarketSnapshot(null);
      setError('');
    }
  };

  const resumeScanning=()=>{
    setCandidates([]);
    setSelectedCandidateIndex(0);
    setMarketSnapshot(null);
    setError('');
    setPreview(undefined);
    setPreviewSize(undefined);
    setPreviewZoom(1);
    setPreviewPan({x:0,y:0});
    setScanBounds(undefined);
    setDetectedBounds(undefined);
    setSourceFile(undefined);
    if(!cameraActive){
      void startCamera();
    }else if(videoRef.current){
      void videoRef.current.play().catch(()=>{});
    }
  };

  const openScanner=()=>{
    setOpen(true);
    setPreview(undefined);
    setPreviewSize(undefined);
    setScanBounds(undefined);
    setDetectedBounds(undefined);
    setPreviewZoom(1);
    setPreviewPan({x:0,y:0});
    void startCamera();
  };

  const changePreviewZoom=(value:number)=>{
    if(!photoRef.current){setPreviewZoom(value);return;}
    if(value===1){setPreviewZoom(1);setPreviewPan({x:0,y:0});return;}
    const rect=photoRef.current.getBoundingClientRect();
    const focusX=scanBounds?scanBounds.x+scanBounds.width/2:.5;
    const focusY=scanBounds?scanBounds.y+scanBounds.height/2:.5;
    const maxX=(value-1)*rect.width/2,maxY=(value-1)*rect.height/2;
    const nextX=previewPan.x+(focusX-.5)*rect.width*(previewZoom-value);
    const nextY=previewPan.y+(focusY-.5)*rect.height*(previewZoom-value);
    setPreviewZoom(value);
    setPreviewPan({x:Math.max(-maxX,Math.min(maxX,nextX)),y:Math.max(-maxY,Math.min(maxY,nextY))});
  };

  const beginCropDrag=(corner:'top-left'|'top-right'|'bottom-left'|'bottom-right',event:React.PointerEvent<HTMLButtonElement>)=>{
    event.preventDefault();event.stopPropagation();
    cropDrag.current={pointerId:event.pointerId,corner,startX:event.clientX,startY:event.clientY};
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const beginCropMove=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(event.button!==0||!scanBounds)return;
    event.preventDefault();event.stopPropagation();
    cropDrag.current={pointerId:event.pointerId,corner:'move',startX:event.clientX,startY:event.clientY,startBounds:scanBounds};
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const finishCropDrag=(event:React.PointerEvent<HTMLElement>)=>{
    if(cropDrag.current.pointerId!==event.pointerId)return;
    cropDrag.current={pointerId:-1,corner:null,startX:0,startY:0};
  };

  const beginPan=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(previewZoom<=1||event.button!==0)return;
    event.preventDefault();
    panDrag.current={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,originX:previewPan.x,originY:previewPan.y};
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const movePan=(event:React.PointerEvent<HTMLDivElement>)=>{
    const drag=panDrag.current;
    if(!drag||drag.pointerId!==event.pointerId||!photoRef.current)return;
    const rect=photoRef.current.getBoundingClientRect();
    const maxX=(previewZoom-1)*rect.width/2,maxY=(previewZoom-1)*rect.height/2;
    setPreviewPan({
      x:Math.max(-maxX,Math.min(maxX,drag.originX+event.clientX-drag.startX)),
      y:Math.max(-maxY,Math.min(maxY,drag.originY+event.clientY-drag.startY)),
    });
  };

  const finishPan=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(panDrag.current?.pointerId!==event.pointerId)return;
    panDrag.current=null;
  };

  const moveCrop=(event:React.PointerEvent<HTMLDivElement>)=>{
    const drag=cropDrag.current;
    if(drag.pointerId!==event.pointerId||!drag.corner||!photoRef.current)return;
    const rect=photoRef.current.getBoundingClientRect();
    const scaledWidth=rect.width*previewZoom,scaledHeight=rect.height*previewZoom;
    const imageLeft=rect.left+(rect.width-scaledWidth)/2+previewPan.x,imageTop=rect.top+(rect.height-scaledHeight)/2+previewPan.y;
    if(drag.corner==='move'&&drag.startBounds){
      const start=drag.startBounds;
      const dx=(event.clientX-drag.startX)/scaledWidth,dy=(event.clientY-drag.startY)/scaledHeight;
      setScanBounds({...start,x:Math.max(0,Math.min(1-start.width,start.x+dx)),y:Math.max(0,Math.min(1-start.height,start.y+dy))});
      setCandidates([]);setError('');return;
    }
    const x=Math.max(0,Math.min(1,(event.clientX-imageLeft)/scaledWidth));
    const y=Math.max(0,Math.min(1,(event.clientY-imageTop)/scaledHeight));
    setScanBounds(previous=>{
      if(!previous)return previous;
      let left=previous.x,top=previous.y,right=previous.x+previous.width,bottom=previous.y+previous.height;
      const minimum=.035;
      if(drag.corner==='top-left'){left=Math.min(x,right-minimum);top=Math.min(y,bottom-minimum)}
      if(drag.corner==='top-right'){right=Math.max(x,left+minimum);top=Math.min(y,bottom-minimum)}
      if(drag.corner==='bottom-left'){left=Math.min(x,right-minimum);bottom=Math.max(y,top+minimum)}
      if(drag.corner==='bottom-right'){right=Math.max(x,left+minimum);bottom=Math.max(y,top+minimum)}
      left=Math.max(0,left);top=Math.max(0,top);right=Math.min(1,right);bottom=Math.min(1,bottom);
      return{x:left,y:top,width:right-left,height:bottom-top};
    });
    setCandidates([]);setError('');
  };

  const nudgeCrop=(corner:'top-left'|'top-right'|'bottom-left'|'bottom-right',event:React.KeyboardEvent<HTMLButtonElement>)=>{
    const step=event.shiftKey?.02:.005;
    const deltaX=event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0;
    const deltaY=event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0;
    if(!deltaX&&!deltaY)return;
    event.preventDefault();
    setScanBounds(previous=>{
      if(!previous)return previous;
      let left=previous.x,top=previous.y,right=previous.x+previous.width,bottom=previous.y+previous.height;
      const minimum=.035;
      if(corner==='top-left'){left=Math.min(right-minimum,Math.max(0,left+deltaX));top=Math.min(bottom-minimum,Math.max(0,top+deltaY))}
      if(corner==='top-right'){right=Math.max(left+minimum,Math.min(1,right+deltaX));top=Math.min(bottom-minimum,Math.max(0,top+deltaY))}
      if(corner==='bottom-left'){left=Math.min(right-minimum,Math.max(0,left+deltaX));bottom=Math.max(top+minimum,Math.min(1,bottom+deltaY))}
      if(corner==='bottom-right'){right=Math.max(left+minimum,Math.min(1,right+deltaX));bottom=Math.max(top+minimum,Math.min(1,bottom+deltaY))}
      return{x:left,y:top,width:right-left,height:bottom-top};
    });
  };

  // Choose file and prepare zoom & crop workspace
  const chooseFile=async(file?:File,preferredBounds?:NormalizedBounds,autoSearch=false)=>{
    if(!file)return;
    stopCamera();
    setCandidates([]);
    setSelectedCandidateIndex(0);
    setError('');
    setBusy(true);
    setSourceFile(file);
    setPreviewZoom(1);
    setPreviewPan({x:0,y:0});
    try{
      const {canvas:sourceCanvas,width,height}=await loadSourceCanvas(file);
      try{
        const previewCanvas=document.createElement('canvas');
        const scale=Math.min(1,1080/Math.max(width,height));
        previewCanvas.width=Math.round(width*scale);
        previewCanvas.height=Math.round(height*scale);
        const pctx=previewCanvas.getContext('2d');
        pctx?.drawImage(sourceCanvas,0,0,previewCanvas.width,previewCanvas.height);
        const previewUrl=previewCanvas.toDataURL('image/jpeg',0.90);
        previewCanvas.width=0;previewCanvas.height=0;

        let bounds:NormalizedBounds;
        if(preferredBounds){
          bounds=preferredBounds;
        }else{
          // Auto-detect card boundary in background
          const detectCanvas=document.createElement('canvas');
          detectCanvas.width=160;
          detectCanvas.height=Math.max(1,Math.round(160*height/width));
          const dctx=detectCanvas.getContext('2d');
          dctx?.drawImage(sourceCanvas,0,0,detectCanvas.width,detectCanvas.height);
          const idata=dctx?.getImageData(0,0,detectCanvas.width,detectCanvas.height);
          const rawBounds=idata?detectCardBounds({data:idata.data,width:detectCanvas.width,height:detectCanvas.height}):null;
          detectCanvas.width=0;detectCanvas.height=0;

          bounds=rawBounds?{
            x:rawBounds.x/160,
            y:rawBounds.y/(160*height/width),
            width:rawBounds.width/160,
            height:rawBounds.height/(160*height/width),
          }:{
            x:0.08,
            y:0.06,
            width:0.84,
            height:0.88,
          };
        }

        setPreview(previewUrl);
        setPreviewSize({width,height});
        setScanBounds(bounds);
        setDetectedBounds(bounds);

        if(autoSearch){
          const matches=await executeHybridScan(file,bounds);
          if(matches&&matches.length>0){
            triggerHaptic([40,50,40]);
            setCandidates(matches);
            setSelectedCandidateIndex(0);
          }else{
            setError(id?'Sesuaikan bingkai di sekeliling kartu lalu tekan Cari Kartu.':'Adjust the frame around the card and tap Search Card.');
          }
        }
      }finally{
        sourceCanvas.width=0;sourceCanvas.height=0;
      }
    }catch{
      setError(id?'Gambar tidak dapat dibuka. Coba JPEG, PNG, atau WebP.':'Could not open that image. Try JPEG, PNG, or WebP.');
    }finally{
      setBusy(false);
    }
  };

  const scanBlob=async(blob:Blob,isManual=false):Promise<CardScanCandidate[]|null>=>{
    const vpsScannerUrl=process.env.NEXT_PUBLIC_CARD_SCANNER_URL||'https://scan.vivreplay.com';
    const formData=new FormData();
    formData.append('image',blob,'card-scan.jpg');
    if(isManual){
      formData.append('manual','true');
    }
    if(game==='pokemon'||game==='one-piece'){
      formData.append('game',game);
    }
    try{
      const res=await fetch(`${vpsScannerUrl.replace(/\/+$/,'')}/api/scan`,{
        method:'POST',
        body:formData,
        signal:AbortSignal.timeout(4500),
      });
      if(!res.ok)return null;
      type RawScanCandidate=CardScanCandidate&{card?:Partial<CardScanCandidate>};
      const data=await res.json() as {status:string;product?:RawScanCandidate;candidates?:RawScanCandidate[]};
      const rawList:RawScanCandidate[]=data.candidates?.length?data.candidates:data.product?[data.product]:[];
      if(rawList.length>0){
        const candidates:CardScanCandidate[]=rawList.map(c=>{
          const card=(c.card??c) as Partial<CardScanCandidate>;
          return {
            id:String(card.id??''),
            game:card.game==='pokemon'?'pokemon':'one-piece',
            code:String(card.code??''),
            name:String(card.name??''),
            setCode:String(card.setCode??''),
            cardNumber:cleanCardNumber(card.cardNumber),
            language:String(card.language??'EN'),
            rarity:String(card.rarity??''),
            variant:card.variant||'Standard',
            imageUrl:card.imageUrl||null,
            score:c.score??c.confidence??card.score??card.confidence??0,
            confidence:c.confidence??card.confidence??0,
          };
        });
        const topScore=candidates[0]?.score??0;
        if(data.status==='match'||topScore>=0.70){
          return candidates;
        }
      }
    }catch{}
    return null;
  };

  const executeHybridScan=async(file:File|Blob,bounds?:NormalizedBounds):Promise<CardScanCandidate[]|null>=>{
    let visualMatches:CardScanCandidate[]|null=null;
    try{
      const croppedBlob=await getCroppedCardBlob(file,bounds);
      visualMatches=await scanBlob(croppedBlob,true);
    }catch{}

    const topScore=visualMatches?.[0]?.score??0;
    // High-confidence visual match (> 0.90) returns immediately
    if(visualMatches&&visualMatches.length>0&&topScore>=0.90){
      return visualMatches;
    }

    try{
      const ocrMatches=await scanFooterOcr(file,game,bounds);
      if(ocrMatches&&ocrMatches.length>0){
        if(visualMatches&&visualMatches.length>0){
          const visualIds=new Set(visualMatches.map(v=>v.id));
          const prioritized=[
            ...ocrMatches.filter(o=>visualIds.has(o.id)),
            ...ocrMatches.filter(o=>!visualIds.has(o.id)),
          ];
          return prioritized;
        }
        return ocrMatches;
      }
    }catch{}

    // If OCR yielded no results (e.g. Japanese text, foreign set code, or unlisted promo number),
    // fallback gracefully to the visual match if score is reasonable (>= 0.70)
    return visualMatches&&visualMatches.length>0&&topScore>=0.70?visualMatches:null;
  };

  // Search card from cropped photo in workspace
  const searchCroppedCard=async()=>{
    if(!sourceFile||busy)return;
    setBusy(true);
    setError('');
    try{
      const matches=await executeHybridScan(sourceFile,scanBounds);
      if(matches&&matches.length>0){
        triggerHaptic([40,50,40]);
        setCandidates(matches);
        setSelectedCandidateIndex(0);
      }else{
        setError(id?'Kartu belum terdeteksi dari foto ini. Coba sesuaikan bingkai atau pilih foto yang lebih tajam.':'No card recognized from this photo. Try adjusting the crop frame or choosing a clearer photo.');
      }
    }catch{
      setError(id?'Gagal memindai gambar. Silakan coba lagi.':'Failed to scan image. Please try again.');
    }finally{
      setBusy(false);
    }
  };

  // Manual camera capture with instant framing handoff
  const capturePhoto=async()=>{
    if(busy)return;
    const video=videoRef.current;
    if(!video||!video.videoWidth||!video.videoHeight)return;
    setBusy(true);
    setError('');
    triggerHaptic(35);
    try{
      const guideBounds=getCameraGuideBounds();
      const blob=await captureVideoFrameBlob(video);
      if(!blob){
        setError(id?'Foto tidak dapat diambil.':'Could not capture frame.');
        return;
      }
      stopCamera();
      const file=new File([blob],'camera-capture.jpg',{type:'image/jpeg'});
      await chooseFile(file,guideBounds,true);
    }catch{
      setError(id?'Gagal memindai kartu. Silakan coba lagi.':'Scan failed. Please try again.');
    }finally{
      setBusy(false);
    }
  };

  const select=async(card:CardScanCandidate)=>{
    if(!onSelect){window.location.assign(cardHref(card,locale));return;}
    setBusy(true);setError('');
    try{await onSelect(card);close(false)}catch{setError(id?'Kartu tidak dapat dibuka. Coba lagi.':'Could not open this card. Try again.')}finally{setBusy(false)}
  };

  const activeCandidate=candidates[selectedCandidateIndex]??candidates[0];

  useEffect(()=>{
    if(!activeCandidate?.id){
      setMarketSnapshot(null);
      return;
    }
    let active=true;
    setMarketSnapshot({loading:true,count:0});
    void fetch(`/api/market/printing-listings?printingId=${encodeURIComponent(activeCandidate.id)}`,{cache:'no-store'})
      .then(async res=>{
        if(!res.ok)return {listings:[]};
        return await res.json() as {listings?:Array<{amount:number;currency:string}>};
      })
      .then(data=>{
        if(!active)return;
        const listings=data.listings??[];
        if(listings.length>0){
          setMarketSnapshot({
            loading:false,
            lowestPrice:listings[0].amount,
            currency:listings[0].currency||'IDR',
            count:listings.length,
          });
        }else{
          setMarketSnapshot({loading:false,count:0});
        }
      })
      .catch(()=>{
        if(active)setMarketSnapshot({loading:false,count:0});
      });
    return ()=>{active=false};
  },[activeCandidate?.id]);

  return <>
    <button
      type="button"
      className={`card-scan-trigger${className?` ${className}`:''}`}
      aria-label={id?'Pindai kartu':'Scan card'}
      title={id?'Pindai kartu':'Scan card'}
      onClick={event=>{event.preventDefault();openScanner()}}
    >
      <CameraIcon size={18} aria-hidden="true"/>
    </button>
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="card-scan-dialog" overlayClassName="card-scan-overlay">
        <DialogHeader className="card-scan-header">
          <DialogTitle>
            {candidates.length>0?(id?'Kartu Ditemukan':'Card Detected'):(id?'Pindai Kartu TCG':'Scan TCG Card')}
          </DialogTitle>
          <DialogDescription>
            {candidates.length>0
              ?(id?'Kartu berhasil dicocokkan.':'Card matched successfully.')
              :cameraActive
              ?(id?'Posisikan kartu di dalam bingkai panduan.':'Place card inside the guide frame.')
              :preview
              ?(id?'Sesuaikan bingkai dan perbesar gambar jika diperlukan.':'Adjust the frame and zoom if needed.')
              :(id?'Pilih kamera atau gambar kartu.':'Choose camera or card image.')}
          </DialogDescription>
        </DialogHeader>

        {cameraActive&&<section className="card-scan-camera-view">
          <div ref={cameraStageRef} className={`card-scan-camera-stage${candidates.length>0?' is-steady':busy?' is-evaluating':''}`}>
            <video
              ref={videoRef}
              className="card-scan-live-video"
              autoPlay
              muted
              playsInline
              onLoadedMetadata={()=>setCameraReady(true)}
              aria-label={id?'Pratinjau kamera':'Camera preview'}
            />
            <div className="card-scan-hud-top">
              <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                <span className="card-scan-vision-pill">
                  <CameraIcon size={12} weight="bold"/>
                  {id?'Pemindai':'Scanner'}
                </span>
              </div>
              <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                {torchAvailable&&<button
                  type="button"
                  className={`card-scan-hud-btn${torchOn?' is-active':''}`}
                  onClick={()=>void toggleTorch()}
                  aria-label={torchOn?(id?'Matikan lampu':'Turn off flashlight'):(id?'Nyalakan lampu':'Turn on flashlight')}
                >
                  <FlashlightIcon size={18} weight={torchOn?'fill':'regular'}/>
                </button>}
                <button
                  type="button"
                  className="card-scan-hud-btn"
                  onClick={()=>close(false)}
                  aria-label={id?'Tutup':'Close'}
                >
                  <XIcon size={18}/>
                </button>
              </div>
            </div>
            <div ref={cameraGuideRef} className="card-scan-camera-guide" aria-hidden="true">
              <div className="card-scan-corner is-top-left"/>
              <div className="card-scan-corner is-top-right"/>
              <div className="card-scan-corner is-bottom-left"/>
              <div className="card-scan-corner is-bottom-right"/>
              <div className="card-scan-beam"/>
            </div>
          </div>

          {candidates.length===0&&<div style={{display:'grid',gap:'4px',justifyItems:'center',margin:'4px 0 2px',minHeight:'22px'}}>
            <p className="card-scan-camera-status" role="status">
              {id?'Posisikan kartu di dalam bingkai lalu tekan Pindai':'Align card inside the frame then tap Scan'}
            </p>
          </div>}

          {candidates.length===0&&<div className="card-scan-source-actions" style={{marginTop:'2px'}}>
            <button
              type="button"
              className="button card-scan-shutter-btn"
              onClick={()=>void capturePhoto()}
              disabled={!cameraReady||busy}
            >
              {busy?<SpinnerGapIcon size={18} className="card-scan-spinner"/>:<CameraIcon size={18} weight="bold"/>}
              {busy?(id?'Memindai…':'Scanning…'):(id?'Pindai Sekarang':'Scan Now')}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={()=>uploadInput.current?.click()}
              disabled={busy}
            >
              <ImageSquareIcon size={17}/>
              {id?'Pilih Gambar':'Upload Image'}
            </button>
          </div>}
        </section>}

        {candidates.length>0&&activeCandidate&&<section className="card-scan-match-sheet" aria-label={id?'Hasil kartu yang cocok':'Card match result'}>
          <div className="card-scan-match-header">
            <div className="card-scan-match-meta">
              <CheckCircleIcon size={18} weight="fill" color="#10b981"/>
              <strong style={{fontSize:'13px',color:'var(--ink)'}}>{id?'Kartu Ditemukan':'Card Detected'}</strong>
            </div>
          </div>

          <div className="card-scan-card-card">
            <div className="card-scan-sheet-thumb">
              <CardArt card={scanDisplayCard(activeCandidate)}/>
            </div>
            <div className="card-scan-sheet-info">
              <h4 className="card-scan-sheet-title" title={activeCandidate.name}>
                {activeCandidate.name}
              </h4>
              <div className="card-scan-sheet-badges">
                {activeCandidate.setCode&&<span className="card-scan-sheet-badge is-set">{activeCandidate.setCode}</span>}
                {cleanCardNumber(activeCandidate.cardNumber)&&<span className="card-scan-sheet-badge">
                  {cleanCardNumber(activeCandidate.cardNumber).includes('/')
                    ? cleanCardNumber(activeCandidate.cardNumber)
                    : `${cleanCardNumber(activeCandidate.cardNumber)}${activeCandidate.setCardCount?`/${activeCandidate.setCardCount}`:''}`}
                </span>}
                {activeCandidate.rarity&&<span className="card-scan-sheet-badge">{pokemonRarityLabel(activeCandidate.rarity,activeCandidate.language)||activeCandidate.rarity}</span>}
                {activeCandidate.language&&<span className="card-scan-sheet-badge">{activeCandidate.language}</span>}
                {activeCandidate.variant&&scanVariantLabel(activeCandidate.variant)!=='Standard'&&<span className="card-scan-sheet-badge">{scanVariantLabel(activeCandidate.variant)}</span>}
              </div>

              <div className="card-scan-sheet-market">
                {marketSnapshot?.loading?(
                  <div className="card-scan-market-bar is-loading">
                    <SpinnerGapIcon size={13} className="card-scan-spinner"/>
                    <span>{id?'Memeriksa listing market…':'Checking market listings…'}</span>
                  </div>
                ):marketSnapshot&&marketSnapshot.lowestPrice?(
                  <div className="card-scan-market-bar is-available">
                    <TagIcon size={14} weight="bold" className="card-scan-market-icon"/>
                    <div className="card-scan-market-details">
                      <span className="card-scan-market-label">{id?'Mulai dari':'From'}</span>
                      <strong className="card-scan-market-price">
                        {formatScanPrice(marketSnapshot.lowestPrice,marketSnapshot.currency,locale)}
                      </strong>
                    </div>
                    <span className="card-scan-market-count">
                      {marketSnapshot.count} {id?'listing aktif':(marketSnapshot.count===1?'listing':'listings')}
                    </span>
                  </div>
                ):(
                  <div className="card-scan-market-bar is-empty">
                    <StorefrontIcon size={14} className="card-scan-market-icon"/>
                    <span>{id?'Belum ada listing aktif di Market':'No active listings in Market'}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {candidates.length>1&&<section className={`card-scan-results${resultScroll.left?' has-left-overflow':''}${resultScroll.right?' has-right-overflow':''}`} aria-label={id?'Pilihan cetakan lain':'Other matching printings'}>
            <header>
              <div className="card-scan-results-title">
                <p>{id?'Pilihan cetakan lain:':'Other matching printings:'}</p>
              </div>
              <div className="card-scan-results-controls">
                <button
                  type="button"
                  aria-label={id?'Geser ke kiri':'Scroll left'}
                  disabled={!resultScroll.left}
                  onClick={()=>resultTrack.current?.scrollBy({left:-240,behavior:'smooth'})}
                >
                  <CaretLeftIcon size={16}/>
                </button>
                <button
                  type="button"
                  aria-label={id?'Geser ke kanan':'Scroll right'}
                  disabled={!resultScroll.right}
                  onClick={()=>resultTrack.current?.scrollBy({left:240,behavior:'smooth'})}
                >
                  <CaretRightIcon size={16}/>
                </button>
              </div>
            </header>
            <div ref={resultTrack} role="region" className="card-scan-results-track" onScroll={updateResultScroll}>
              {candidates.map((card,idx)=>{
                const cleanNumber=cleanCardNumber(card.cardNumber);
                const isSelected=idx===selectedCandidateIndex;
                return (
                  <button
                    type="button"
                    key={card.id}
                    disabled={busy}
                    onClick={()=>{
                      triggerHaptic(20);
                      setSelectedCandidateIndex(idx);
                    }}
                    className={`card-scan-result${card.game==='pokemon'?' pokemon-card-tile':' catalog-card'}${isSelected?' is-selected':''}`}
                    style={isSelected?{outline:'2px solid var(--accent,#f59e0b)',outlineOffset:'2px',borderRadius:'8px'}:undefined}
                  >
                    {card.game==='pokemon'?<CardArt card={scanDisplayCard(card)}/>:<span className="card-stage"><CardArt card={scanDisplayCard(card)}/></span>}
                    {card.game==='pokemon'?(
                      <span className="pokemon-card-caption">
                        <strong>{card.name}</strong>
                        <span className="pokemon-card-meta-row">
                          <small className="pokemon-card-set-badge">{card.setCode.toLowerCase()}</small>
                          {cleanNumber&&<small className="pokemon-card-number">{cleanNumber.includes('/')?cleanNumber:`${cleanNumber}${card.setCardCount?`/${card.setCardCount}`:''}`}</small>}
                          {card.rarity&&<small className="pokemon-card-rarity">{pokemonRarityLabel(card.rarity,card.language)||card.rarity}</small>}
                        </span>
                      </span>
                    ):(
                      <>
                        <span className="card-meta">
                          <span><b>{card.setCode}</b>{cleanNumber&&<small>{cleanNumber}</small>}<small>{card.language}</small></span>
                          {card.rarity&&<span className={`rarity rarity-${card.rarity}`}>{card.rarity}</span>}
                        </span>
                        <span className="card-title"><h3>{card.name}</h3></span>
                        <small className="card-scan-printing-variant">{scanVariantLabel(card.variant)||'Standard'}</small>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </section>}

          <div className={`card-scan-sheet-actions${!onSelect?' has-three':''}`}>
            {onSelect?(
              <button
                type="button"
                className="card-scan-primary-btn"
                onClick={()=>void select(activeCandidate)}
                disabled={busy}
              >
                {selectionPurpose==='filter'?(
                  <>
                    <FunnelIcon size={17} weight="bold"/>
                    {id?'Terapkan Filter':'Apply Filter'}
                  </>
                ):(
                  <>
                    <CheckCircleIcon size={17} weight="bold"/>
                    {id?'Pilih Kartu Ini':'Select This Card'}
                  </>
                )}
              </button>
            ):(
              <>
                <button
                  type="button"
                  className="card-scan-primary-btn"
                  onClick={()=>void select(activeCandidate)}
                  disabled={busy}
                >
                  <ArrowSquareOutIcon size={17} weight="bold"/>
                  {id?'Buka Detail Kartu':'View Card Details'}
                </button>
                <a
                  href={`${locale==='ID'?'/id':''}/market?card=${encodeURIComponent(activeCandidate.name||activeCandidate.code)}`}
                  className="card-scan-secondary-btn"
                  target="_blank"
                  rel="noreferrer"
                >
                  <StorefrontIcon size={15}/>
                  {id?'Cari di Market':'Browse Market'}
                </a>
              </>
            )}
            <button
              type="button"
              className="card-scan-secondary-btn"
              onClick={resumeScanning}
              disabled={busy}
            >
              <ArrowsCounterClockwiseIcon size={15}/>
              {id?'Pindai Lain':'Scan Next'}
            </button>
          </div>
        </section>}

        {preview&&!cameraActive&&!candidates.length&&<div className="card-scan-workspace">
          <div
            ref={photoRef}
            className={`card-scan-photo${previewZoom>1?' is-zoomed':''}`}
            onPointerDown={beginPan}
            onPointerMove={event=>{moveCrop(event);movePan(event)}}
            onPointerUp={event=>{finishCropDrag(event);finishPan(event)}}
            onPointerCancel={event=>{finishCropDrag(event);finishPan(event)}}
            style={previewSize?{aspectRatio:`${previewSize.width}/${previewSize.height}`,width:`min(100%, ${Math.min(520,320*previewSize.width/previewSize.height)}px)`}:undefined}
          >
            <div className="card-scan-photo-content" style={{left:`calc(50% - ${previewZoom*50}% + ${previewPan.x}px)`,top:`calc(50% - ${previewZoom*50}% + ${previewPan.y}px)`,width:`${previewZoom*100}%`,height:`${previewZoom*100}%`}}>
              <Image src={preview} width={previewSize?.width??440} height={previewSize?.height??314} unoptimized alt={id?'Foto kartu yang dipilih':'Selected card photo'}/>
            </div>
            {scanBounds&&<div
              className="card-scan-crop-box"
              onPointerDown={beginCropMove}
              style={{left:`calc(50% + ${(scanBounds.x-.5)*previewZoom*100}% + ${previewPan.x}px)`,top:`calc(50% + ${(scanBounds.y-.5)*previewZoom*100}% + ${previewPan.y}px)`,width:`${scanBounds.width*previewZoom*100}%`,height:`${scanBounds.height*previewZoom*100}%`}}
              aria-label={id?'Batas kartu yang bisa diatur':'Adjustable card outline'}
            >
              {(['top-left','top-right','bottom-left','bottom-right'] as const).map(corner=>(
                <button
                  key={corner}
                  type="button"
                  className={`card-scan-crop-handle is-${corner}`}
                  aria-label={id?`Atur sudut ${corner}`:`Adjust ${corner} corner`}
                  onPointerDown={event=>beginCropDrag(corner,event)}
                  onKeyDown={event=>nudgeCrop(corner,event)}
                />
              ))}
            </div>}
          </div>
        </div>}

        {preview&&!cameraActive&&!candidates.length&&<div className="card-scan-crop-tools">
          <span>{id?'Seret sudut atau bingkai untuk memilih area kartu. Perbesar foto lalu geser untuk memfokuskan kartu.':'Drag a corner or the frame to select the card area. Zoom in and pan to focus the card.'}</span>
          <label className="card-scan-zoom">
            <span>Zoom</span>
            <input type="range" min="1" max="5" step=".1" value={previewZoom} onChange={event=>changePreviewZoom(Number(event.target.value))} aria-label={id?'Perbesar pratinjau':'Zoom preview'}/>
            <output>{Math.round(previewZoom*100)}%</output>
          </label>
          <button type="button" className="card-scan-crop-reset" onClick={()=>{setScanBounds(detectedBounds);setPreviewZoom(1);setPreviewPan({x:0,y:0});setCandidates([]);setError('')}} disabled={!detectedBounds}>
            {id?'Atur ulang':'Reset view'}
          </button>
        </div>}

        {preview&&!cameraActive&&!candidates.length&&<button
          type="button"
          className="button card-scan-submit"
          disabled={busy}
          onClick={()=>void searchCroppedCard()}
        >
          {busy?<SpinnerGapIcon size={18} className="card-scan-spinner"/>:<CameraIcon size={18} weight="bold"/>}
          {busy?(id?'Mencari kartu…':'Searching card…'):(id?'Cari Kartu':'Search Card')}
        </button>}

        {!cameraActive&&!candidates.length&&<div className="card-scan-source-actions">
          <button type="button" className="button secondary" onClick={()=>{setPreview(undefined);setScanBounds(undefined);if(useCameraPicker){setError('');cameraInput.current?.click()}else void startCamera()}}>
            <CameraIcon size={17}/>
            {id?'Buka Kamera':'Open Camera'}
          </button>
          <button type="button" className="button secondary" onClick={()=>uploadInput.current?.click()}>
            <ImageSquareIcon size={17}/>
            {preview?(id?'Ganti Gambar':'Change Image'):(id?'Pilih Gambar':'Choose Image')}
          </button>
        </div>}

        <input ref={cameraInput} className="sr-only" type="file" accept="image/*" capture="environment" onChange={event=>{void chooseFile(event.currentTarget.files?.[0]);event.currentTarget.value=''}}/>
        <input ref={uploadInput} className="sr-only" type="file" accept="image/*" onChange={event=>{void chooseFile(event.currentTarget.files?.[0]);event.currentTarget.value=''}}/>

        {error&&<p className="card-scan-error" role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  </>;
}
