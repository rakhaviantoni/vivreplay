import {headers} from 'next/headers';
import {VivreMark} from '@/components/tcg/brand-assets';

export default async function Loading(){
  const requestHeaders=await headers();
  const isIndonesian=requestHeaders.get('x-locale')==='ID'||requestHeaders.get('x-middleware-rewrite')?.startsWith('/id');
  const rawPath=requestHeaders.get('x-vivreplay-path')??'/';
  const normalizedPath=(rawPath.split(/[?#]/)[0]||'/').replace(/^\/id(?=\/|$)/,'')||'/';
  if(normalizedPath==='/'){
    return <div className="home-preloader is-one-piece" aria-hidden="true"><div className="home-preloader-inner"><span className="home-preloader-mark"><VivreMark size={64}/></span><span className="home-preloader-word">VivrePlay</span></div></div>;
  }
  if(normalizedPath==='/pokemon'){
    return <div className="home-preloader is-pokemon" aria-hidden="true"><div className="home-preloader-half home-preloader-half-top"/><div className="home-preloader-half home-preloader-half-bottom"/><div className="home-preloader-band"/><div className="home-preloader-ring"><span className="home-preloader-mark"><VivreMark size={34}/></span></div></div>;
  }
  const label=isIndonesian?'Memuat halaman':'Loading page';
  return <div className="route-loading-page" aria-busy="true" aria-label={label}>
    <div className="route-loading-brand" role="status">
      <VivreMark size={34}/>
      <span>{label}</span>
      <i aria-hidden="true"/>
    </div>
  </div>;
}
