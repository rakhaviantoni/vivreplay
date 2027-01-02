import type {Metadata} from 'next';
import Script from 'next/script';
import {headers} from 'next/headers';
import {LocaleProvider} from '@/components/locale-provider';
import {Shell} from '@/components/tcg/shell';
import {BrandLaunchPreloader} from '@/components/tcg/brand-launch-preloader';
import {DeferredWebFonts} from '@/components/tcg/deferred-web-fonts';
import './globals.css';
import './vault.css';
import './vivreplay.css';
import './catalog-workbench.css';
import './mobile.css';
import './card-scan.css';

const homePreloaderCriticalCss=`.home-preloader{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;overflow:hidden;pointer-events:none}.home-preloader.is-one-piece{background:#f7f1e5;color:#182e25}html[data-theme='dark'] .home-preloader.is-one-piece{background:#08131d;color:#fffaf0}.home-preloader-inner{display:grid;justify-items:center;gap:14px}.home-preloader-word{font:600 22px/1 var(--display-font,var(--font-sans));letter-spacing:-.03em}.home-preloader-route{width:224px;height:28px;overflow:visible;color:#bd8530}.home-preloader-route path{stroke:currentColor}.home-preloader-x path{stroke:#b84524}html[data-theme='dark'] .home-preloader-route{color:#d7a73c}html[data-theme='dark'] .home-preloader-x path{stroke:#e86f4c}.home-preloader-mark{display:inline-grid;place-items:center;transform-origin:50% 50%}.home-preloader.is-pokemon{background:transparent}.home-preloader-half{position:absolute;left:0;right:0;height:50%}.home-preloader-half-top{top:0;background:#d23b2f}.home-preloader-half-bottom{bottom:0;background:#f5f0e6}html[data-theme='dark'] .home-preloader-half-bottom{background:#121a23}.home-preloader-band{position:absolute;left:0;right:0;top:calc(50% - 5px);height:10px;background:#1d2024}.home-preloader-ring{position:relative;z-index:2;display:grid;place-items:center;width:76px;height:76px;border:6px solid #1d2024;border-radius:50%;background:#f5f0e6}html[data-theme='dark'] .home-preloader-ring{background:#121a23;border-color:#f5f0e6}html[data-home-preloader-seen='1'] .home-preloader{display:none!important}@media (prefers-reduced-motion:reduce){.home-preloader{display:none}}`;
const homePreloaderBootScript=`try{var p=location.pathname.replace(/^\\/id(?=\\/|$)/,'')||'/';var k=p==='/pokemon'?'vivreplay:home-preloader:pokemon':p==='/'?'vivreplay:home-preloader:one-piece':'';if(k&&sessionStorage.getItem(k)==='1')document.documentElement.setAttribute('data-home-preloader-seen','1');}catch(e){}`;
const siteName='VivrePlay';
const description='A premium One Piece Card Game companion for cards, decks, collections, and play.';
export const metadata:Metadata={
  metadataBase:new URL('https://vivreplay.com'),
  title:{default:siteName,template:`%s | ${siteName}`},
  description,
  applicationName:siteName,
  keywords:['VivrePlay','One Piece Card Game','OPTCG','TCG cards','deck builder','card collection'],
  icons:{icon:[{url:'/brand/vivreplay-icon-192.png?v=4',type:'image/png',sizes:'192x192'},{url:'/brand/vivreplay-icon-512.png?v=4',type:'image/png',sizes:'512x512'}],apple:[{url:'/brand/vivreplay-icon-192.png?v=4',sizes:'192x192',type:'image/png'}]},
  manifest:'/manifest.webmanifest?v=3',
  openGraph:{type:'website',siteName,title:siteName,description,images:[{url:'/brand/vivreplay-og.png',width:1200,height:630,alt:'VivrePlay'}]},
  twitter:{card:'summary_large_image',title:siteName,description,images:['/brand/vivreplay-og.png']},
};
export default async function RootLayout({children}:{children:React.ReactNode}){
  const requestHeaders=await headers();
  const locale=requestHeaders.get('x-locale')==='ID'||requestHeaders.get('x-middleware-rewrite')?.startsWith('/id')?'id':'en';
  const initialPath=requestHeaders.get('x-vivreplay-path')??'/';
  const structuredData={
    '@context':'https://schema.org',
    '@graph':[
      {'@type':'Organization','@id':'https://vivreplay.com/#organization','name':'VivrePlay','url':'https://vivreplay.com/','logo':{'@type':'ImageObject','url':'https://vivreplay.com/brand/vivreplay-icon-192.png'},'description':'An independent fan-made companion for the One Piece Card Game, with a card archive, deck tools, collection management, Market listings, and table practice.'},
      {'@type':'WebSite','@id':'https://vivreplay.com/#website','url':'https://vivreplay.com/','name':'VivrePlay','publisher':{'@id':'https://vivreplay.com/#organization'},'inLanguage':['en','id']},
    ],
  };
  return (
    <html lang={locale}>
      <head>
        <style id="home-preloader-critical" dangerouslySetInnerHTML={{__html:homePreloaderCriticalCss}}/>
        <script dangerouslySetInnerHTML={{__html:homePreloaderBootScript}}/>
        <link rel="preconnect" href="https://shqwaqxpxsyjafxdcibj.supabase.co"/>
        <link rel="preconnect" href="https://fonts.googleapis.com"/>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous"/>
      </head>
      <body>
        <DeferredWebFonts/>
        <BrandLaunchPreloader language={locale} market={initialPath.split(/[/?#]/).includes('market')}/>
        <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(structuredData)}}/>
        <Script id="error-guard" strategy="beforeInteractive">{`window.addEventListener('error',function(e){if(e&&e.message&&e.message.indexOf("reading 'startTime'")!==-1){e.preventDefault();e.stopImmediatePropagation()}});`}</Script>
        <LocaleProvider initialLocale={locale==='id'?'ID':'EN'}><Shell initialPath={initialPath}>{children}</Shell></LocaleProvider>
      </body>
    </html>
  );
}
