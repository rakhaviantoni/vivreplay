'use client';

import {useRouteLocale} from '@/components/locale-provider';
import Link from '@/components/ui/localized-link';
import {useEffect, useRef, useState} from 'react';
import gsap from 'gsap';
import {ScrollTrigger} from 'gsap/ScrollTrigger';
import {ArrowUpRightIcon as ArrowUpRight, SealCheckIcon as BadgeCheck, PlayCircleIcon as CirclePlay, StackIcon as Layers3, BooksIcon as Library, PauseIcon as Pause, PlayIcon as Play, ShoppingBagIcon as ShoppingBag, SwordIcon as Swords} from '@phosphor-icons/react';
import {CardArt} from './card-art';
import {VivreMark} from './brand-assets';
import {DepthCarousel} from './depth-carousel';
import {SetsExperience} from './sets-experience';
import {useLocalizedRouter as useRouter} from '@/lib/use-localized-router';
import type {Card} from '@/packages/card-data/catalog';
import {pokemonRarityFallbackScore,pokemonRarityScore} from '@/lib/pokemon-rarity';
import {useAccount} from '@/lib/client';
import {preferredPokemonCardLanguage,type PokemonCardLanguage} from '@/lib/pokemon-card-language';
import {versionedCardCatalogUrl} from '@/lib/card-catalog-cache';

type Identity = {id:string;code:string;name:string;color:string;card_type:Card['type'];cost:number;power:number;effect_text?:string};
type Row = {id:string;card_image_url:string|null;rarity:string|null;set_code:string;set_name:string;language:string;printing_code:string|null;variant?:string|null;source_payload?:Record<string,unknown>|null;tcg_card_assets?:Array<{kind:string;object_key:string}>;tcg_card_identities:Identity};
type PokemonFeaturedCard={id:string;code:string;name:string;color:string;type:string;cost:number;power:number;rarity:string;effect:string;imageUrl:string;setCode:string;language:string;printingCode:string;localCardNumber:string;variant:string;gameSlug:'pokemon'};
type PokemonSet = {code:string;name:string;releaseYear:number;releaseDate?:string;mainSetTotal:number;parallelsTotal:number;productImageUrl?:string;featuredCards?:PokemonFeaturedCard[]};
const metaLeaderCodes=['OP09-062','OP17-079','OP14-020','ST30-001'];

function setRank(code:string){const match=code.toUpperCase().match(/^(OP|EB|ST|PRB|P|DON)[-_ ]?0*(\d+)/);if(!match)return 0;const family:{[key:string]:number}={OP:600,EB:500,ST:400,PRB:300,P:200,DON:100};return (family[match[1]]??0)*1000+Number(match[2]);}

function pokemonHeroRarityScore(row:Row){const sourceRarity=typeof row.source_payload?.rarity==='string'?row.source_payload.rarity:null;const score=Math.max(pokemonRarityScore(row.rarity,row.language,row.set_code,row.printing_code),pokemonRarityScore(sourceRarity,row.language,row.set_code,row.printing_code),pokemonRarityFallbackScore(row.tcg_card_identities.name,row.source_payload,row.printing_code));return score+(/parallel|alternate|alt.?art|_p\d+/i.test(row.variant??'')?5:0)}
function pokemonRowKey(row:Row){const name=row.tcg_card_identities.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');return name||String(row.printing_code??row.tcg_card_identities.code)}

function asCard(row:Row, index:number, game:'one-piece'|'pokemon'='one-piece'):Card&{gameSlug?:string} {
  const identity=row.tcg_card_identities;
  const number=String(row.source_payload?.localId??row.printing_code??identity.code).replace(/_p\d+$/i,'');
  return {id:row.id,code:identity.code,name:identity.name,color:game==='pokemon'?'Yellow':identity.color,type:game==='pokemon'?'Character':identity.card_type,cost:identity.cost,power:identity.power,rarity:row.rarity??'',art:index,effect:identity.effect_text??'',imageUrl:row.card_image_url??undefined,imageSource:'external',setCode:row.set_code,language:row.language,printingCode:row.printing_code??identity.code,localCardNumber:game==='pokemon'?number:undefined,variant:row.variant??undefined,assetPath:row.tcg_card_assets?.find(asset=>asset.kind==='small')?.object_key,gameSlug:game==='pokemon'?'pokemon':undefined};
}

function PokemonHomeSets({language,locale}:{language:PokemonCardLanguage;locale:'EN'|'ID'}){
  const [sets,setSets]=useState<Array<{code:string;name:string;count:number;cards:Array<Card&{gameSlug?:string}>}>>([]);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState(false);
  const [reload,setReload]=useState(0);
  const id=locale==='ID';
  const router=useRouter();
  useEffect(()=>{let active=true;void (async()=>{await Promise.resolve();if(!active)return;setLoading(true);setLoadError(false);const response=await fetch(versionedCardCatalogUrl(`/api/cards/sets?game=pokemon&language=${language}&includeCards=9`),{cache:'force-cache'});if(!response.ok)throw new Error('Could not load Pokémon sets');const available=(await response.json() as {sets?:PokemonSet[]}).sets??[];const releases=available.slice(0,30).flatMap(set=>{const cards=(set.featuredCards??[]).map((record,index)=>({id:record.id,code:record.code,name:record.name,color:record.color,type:'Character' as Card['type'],cost:record.cost,power:record.power,rarity:record.rarity,art:index,effect:record.effect,imageUrl:record.imageUrl,imageSource:'external' as const,setCode:record.setCode,language:record.language,printingCode:record.printingCode,localCardNumber:record.localCardNumber,variant:record.variant,gameSlug:'pokemon' as const}));return cards.length?[{code:set.code,name:set.name,count:set.mainSetTotal,cards}]:[]});if(active)setSets(releases.slice(0,6))})().catch(()=>{if(active){setSets([]);setLoadError(true)}}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[language,reload]);
  const localize=(href:string)=>id?`/id${href}`:href;
  return <section className="home-sets home-reveal"><div className="section-heading"><div><p className="eyebrow">{id?'SET POKÉMON':'POKÉMON SETS'}</p><h2>{id?'Jelajahi set':'Browse Pokémon sets'}</h2><p>{id?'Pilih satu set untuk melihat kartu unggulan dan seluruh daftarnya.':'Open a set to see featured cards and its full card list.'}</p></div><Link className="text-action" href={localize('/pokemon/sets')}>{id?'Semua set':'All sets'} <ArrowUpRight size={15}/></Link></div>{loading?<div className="sets-skeleton" aria-label={id?'Memuat set Pokémon':'Loading Pokémon sets'}><i/><i/><i/></div>:sets.length?<div className="set-release-grid">{sets.map(set=><article className="set-release" key={set.code}><header><div><span>{set.code}</span><h3>{set.name}</h3></div><small>{set.count.toLocaleString(id?'id-ID':'en-US')} {id?'kartu':'cards'}</small></header><DepthCarousel className="set-card-carousel" label={`${set.code} ${id?'kartu unggulan':'featured cards'}`} items={set.cards.map(card=>({id:card.id,label:`${id?'Buka':'Open'} ${card.name}`,onSelect:()=>router.push(localize(`/pokemon/cards?${new URLSearchParams({set:set.code,number:card.localCardNumber??card.code,lang:card.language??'EN'})}`)),content:<CardArt card={card}/> }))}/><Link href={localize(`/pokemon/cards?set=${encodeURIComponent(set.code)}`)} className="set-all-link">{id?`Lihat semua kartu ${set.code}`:`View all ${set.code} cards`} <ArrowUpRight size={15}/></Link></article>)}</div>:<div className="pokemon-home-set-empty">{loadError?<><p>{id?'Set Pokémon gagal dimuat.':'Could not load Pokémon sets.'}</p><button type="button" onClick={()=>{setLoading(true);setLoadError(false);setReload(value=>value+1)}}>{id?'Coba lagi':'Try again'}</button></>:<><p>{id?'Kartu untuk ditampilkan belum tersedia.':'No set cards are ready to feature.'}</p><Link href={localize('/pokemon/sets')}>{id?'Lihat semua set':'Browse all sets'} <ArrowUpRight size={15}/></Link></>}</div>}</section>;
}

export function HomeExperience({game='one-piece'}:{game?:'one-piece'|'pokemon'}){
  const pokemon=game==='pokemon';
  const [cards,setCards]=useState<Array<Card&{gameSlug?:string}>>([]);
  const [leaders,setLeaders]=useState<Array<Card&{gameSlug?:string}>>([]);
  const [heroCardsLoadedFor,setHeroCardsLoadedFor]=useState<'one-piece'|'pokemon'|null>(null);
  const heroCardsReady=heroCardsLoadedFor===game;
  const [motionPaused,setMotionPaused]=useState(false);
  const [preloaderDone,setPreloaderDone]=useState(false);
  const routeLocale=useRouteLocale();
  const [localeOverride,setLocaleOverride]=useState<{route:'EN'|'ID';value:'EN'|'ID'}|null>(null);
  const language=localeOverride&&localeOverride.route===routeLocale?localeOverride.value:routeLocale;
  const [pokemonLanguage,setPokemonLanguage]=useState<PokemonCardLanguage>('EN');
  const {data:account}=useAccount();
  const heroRef=useRef<HTMLElement>(null);
  const mainRef=useRef<HTMLElement>(null);
  const preloaderRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const storageKey=`vivreplay:home-preloader:${pokemon?'pokemon':'one-piece'}`;
    let seen=false;
    try{seen=window.sessionStorage.getItem(storageKey)==='1'}catch{}
    if(reduced||seen){
      setPreloaderDone(true);
      return;
    }
    const loader=preloaderRef.current;
    if(!loader){
      setPreloaderDone(true);
      return;
    }
    const finish=()=>{
      try{window.sessionStorage.setItem(storageKey,'1')}catch{}
      setPreloaderDone(true);
    };
    const safety=window.setTimeout(finish,3200);
    const ctx=gsap.context(()=>{
      const tl=gsap.timeline({onComplete:()=>{window.clearTimeout(safety);finish()}});
      if(pokemon){
        // Ball drop, three-beat shake, then the shell opens along its centre band.
        gsap.set('.home-preloader-half-top',{yPercent:0});
        gsap.set('.home-preloader-half-bottom',{yPercent:0});
        tl.fromTo('.home-preloader-ring',{y:-140,opacity:0},{y:0,opacity:1,duration:0.62,ease:'bounce.out'})
          .to('.home-preloader-ring',{keyframes:[{rotate:-14},{rotate:12},{rotate:-9},{rotate:6},{rotate:0}],duration:0.7,ease:'power1.inOut'},'+=0.05')
          .fromTo('.home-preloader-mark',{scale:1},{scale:1.18,duration:0.18,ease:'power2.out',yoyo:true,repeat:1},'-=0.12')
          .to('.home-preloader-ring',{scale:1.6,opacity:0,duration:0.42,ease:'power3.in'},'+=0.04')
          .to('.home-preloader-band',{scaleY:0,duration:0.3,ease:'power3.in'},'<')
          .to('.home-preloader-half-top',{yPercent:-101,duration:0.7,ease:'power4.inOut'},'<0.1')
          .to('.home-preloader-half-bottom',{yPercent:101,duration:0.7,ease:'power4.inOut'},'<');
      }else{
        // The compass needle swings and settles, charts a route to X, then fades cleanly into the hero.
        tl.fromTo('.home-preloader-mark',{rotate:-220,scale:0.7,opacity:0},{rotate:0,scale:1,opacity:1,duration:0.95,ease:'elastic.out(1,0.5)'})
          .fromTo('.home-preloader-word',{y:12,opacity:0},{y:0,opacity:1,duration:0.4,ease:'power3.out'},0.32)
          .fromTo('.home-preloader-route-line',{strokeDashoffset:1},{strokeDashoffset:0,duration:0.78,ease:'power2.inOut'},0.28)
          .fromTo('.home-preloader-x-1',{strokeDashoffset:1},{strokeDashoffset:0,duration:0.16,ease:'power3.out'},'-=0.08')
          .fromTo('.home-preloader-x-2',{strokeDashoffset:1},{strokeDashoffset:0,duration:0.16,ease:'power3.out'},'-=0.06')
          .fromTo('.home-preloader-x',{scale:0.86},{scale:1.12,duration:0.14,ease:'power2.out',yoyo:true,repeat:1,transformOrigin:'210px 12px'},'<')
          .to('.home-preloader-inner',{y:-12,opacity:0,duration:0.32,ease:'power3.in'},'+=0.18')
          .to(loader,{opacity:0,duration:0.42,ease:'power2.inOut'},'<0.08');
      }
    },loader);
    return()=>{
      window.clearTimeout(safety);
      ctx.revert();
    };
  },[pokemon]);
  useEffect(()=>{let active=true;
    const catalogUrl=pokemon?`/api/cards/catalog?game=pokemon&language=${pokemonLanguage}&limit=500`:'/api/cards/catalog?language=EN&limit=500';
    const loadFeatured=async()=>{const response=await fetch(catalogUrl,{cache:'force-cache'});const rows=response.ok?(await response.json() as {cards:Row[]}).cards:[];if(!active)return;
      if(pokemon){let sets:PokemonSet[]=[];try{const setResponse=await fetch(`/api/cards/sets?game=pokemon&language=${pokemonLanguage}`,{cache:'force-cache'});if(setResponse.ok)sets=(await setResponse.json() as {sets?:PokemonSet[]}).sets??[]}catch{}const imageRows=rows.filter(row=>row.card_image_url);const orderedSets=[...sets].sort((a,b)=>(b.releaseDate??String(b.releaseYear)).localeCompare(a.releaseDate??String(a.releaseYear)));const latestSet=orderedSets.find(set=>imageRows.some(row=>row.set_code.toLowerCase()===set.code.toLowerCase()));let latestSetRows:Row[]=[];if(latestSet){try{const latestResponse=await fetch(`/api/cards/catalog?game=pokemon&language=${pokemonLanguage}&set=${encodeURIComponent(latestSet.code)}&limit=500`,{cache:'force-cache'});if(latestResponse.ok)latestSetRows=(await latestResponse.json() as {cards:Row[]}).cards}catch{}}const exactSetRows=latestSetRows.filter(row=>row.card_image_url);const catalogSetRows=latestSet?imageRows.filter(row=>row.set_code.toLowerCase()===latestSet.code.toLowerCase()):[];const latestRows=exactSetRows.length?exactSetRows:catalogSetRows.length?catalogSetRows:imageRows;const orderedRows=[...latestRows].sort((a,b)=>pokemonHeroRarityScore(b)-pokemonHeroRarityScore(a));const featuredRows=orderedRows.filter(row=>pokemonHeroRarityScore(row)>=80);const chosenRows=featuredRows.length>=4?featuredRows:orderedRows;const bestByIdentity=new Map<string,Row>();for(const row of chosenRows){const key=pokemonRowKey(row);if(!bestByIdentity.has(key))bestByIdentity.set(key,row)}const featured=[...bestByIdentity.values()].slice(0,4);setCards(imageRows.slice(0,12).map((row,index)=>asCard(row,index,'pokemon')));setLeaders(featured.map((row,index)=>asCard(row,index,'pokemon')));return;}
      const [metaResponse]=await Promise.all([fetch(`/api/cards/catalog?language=EN&codes=${encodeURIComponent(metaLeaderCodes.join(','))}`,{cache:'force-cache'})]);const meta=metaResponse.ok?(await metaResponse.json() as {cards:Row[]}).cards:[];if(!active)return;const sorted=rows.sort((a,b)=>setRank(b.set_code)-setRank(a.set_code)||(a.tcg_card_identities.card_type==='Leader'?0:1)-(b.tcg_card_identities.card_type==='Leader'?0:1)||a.tcg_card_identities.code.localeCompare(b.tcg_card_identities.code));const liveMeta=new Map<string,Row>();for(const row of meta){if(metaLeaderCodes.includes(row.tcg_card_identities.code)&&(!liveMeta.has(row.tcg_card_identities.code)||setRank(row.set_code)>setRank(liveMeta.get(row.tcg_card_identities.code)!.set_code)))liveMeta.set(row.tcg_card_identities.code,row)}setCards(sorted.slice(0,12).map((row,index)=>asCard(row,index)));setLeaders((liveMeta.size?metaLeaderCodes.map(code=>liveMeta.get(code)).filter((row):row is Row=>Boolean(row)):sorted.filter(row=>row.tcg_card_identities.card_type==='Leader').slice(0,4)).map((row,index)=>asCard(row,index)));
    };
    void loadFeatured().catch(()=>{}).finally(()=>{if(active)setHeroCardsLoadedFor(pokemon?'pokemon':'one-piece')});
    return()=>{active=false};
  },[pokemon,pokemonLanguage]);
  useEffect(()=>{
    const onLocale=(event:Event)=>setLocaleOverride({route:routeLocale,value:(event as CustomEvent<'EN'|'ID'>).detail});
    window.addEventListener('vivreplay:locale',onLocale);
    return()=>window.removeEventListener('vivreplay:locale',onLocale);
  },[routeLocale]);
  useEffect(()=>{let active=true;void preferredPokemonCardLanguage(String((account as {profile?:{locale?:string}}|null)?.profile?.locale??'')).then(value=>{if(active)setPokemonLanguage(value)});return()=>{active=false}},[account]);
  useEffect(()=>{
    const root=mainRef.current;
    if(!root)return;
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sections=Array.from(root.querySelectorAll<HTMLElement>('.home-reveal'));
    if(reducedMotion||motionPaused){
      sections.forEach(section=>{
        section.classList.add('is-visible');
        section.style.opacity='1';
        section.style.transform='none';
      });
      return;
    }
    gsap.registerPlugin(ScrollTrigger);
    const ctx=gsap.context(()=>{
      if(heroRef.current&&preloaderDone){
        gsap.from('.home-hero-copy > *',{
          y:18,
          opacity:0,
          duration:0.65,
          stagger:0.08,
          ease:'power3.out',
          clearProps:'transform,opacity',
        });
      }
      if(heroRef.current){
        const heroMapImg=heroRef.current.querySelector('.home-hero-map img');
        if(heroMapImg){
          gsap.to(heroMapImg,{
            yPercent:10,
            ease:'none',
            scrollTrigger:{trigger:heroRef.current,start:'top top',end:'bottom top',scrub:0.85},
          });
        }
        gsap.to('.hero-duel-left',{
          y:-22,
          ease:'none',
          scrollTrigger:{trigger:heroRef.current,start:'top top',end:'bottom top',scrub:0.85},
        });
        gsap.to('.hero-duel-right',{
          y:-14,
          ease:'none',
          scrollTrigger:{trigger:heroRef.current,start:'top top',end:'bottom top',scrub:0.85},
        });
      }
      sections.forEach(section=>{
        section.classList.add('is-visible');
        gsap.fromTo(
          section,
          {y:26,opacity:0},
          {
            y:0,
            opacity:1,
            duration:0.72,
            ease:'power3.out',
            clearProps:'transform,opacity',
            scrollTrigger:{trigger:section,start:'top 86%',once:true},
          },
        );
        const staggerTargets=section.querySelectorAll('.utility-links > a, .market-board > div, .set-release-grid > .set-release');
        if(staggerTargets.length){
          gsap.fromTo(
            staggerTargets,
            {y:18,opacity:0},
            {
              y:0,
              opacity:1,
              duration:0.56,
              stagger:0.08,
              ease:'power3.out',
              clearProps:'transform,opacity',
              scrollTrigger:{trigger:section,start:'top 84%',once:true},
            },
          );
        }
      });
    },mainRef);
    return()=>ctx.revert();
  },[game,motionPaused,preloaderDone]);
  const onePieceCopy=language==='ID'?{
    heroEyebrow:'ONE PIECE CARD GAME',
    title:<>Kenali kartunya.<br/><em>Menangkan pertandingannya.</em></>,
    description:'Telusuri setiap versi cetak. Susun deck. Tentukan langkah berikutnya.',
    cards:'Jelajahi kartu', arena:'Masuk Arena', identities:'Identitas kartu', printings:'Versi cetak', languages:'Bahasa kartu',
    leftName:'Lihat pertandingan', rightName:'Jelajahi meta', pause:'Jeda gerak', resume:'Lanjutkan gerak',
    utilityEyebrow:'EKOSISTEM KARTU TERPADU',
    utilityTitle:<>Mulai dari satu kartu<br/>Bawa ke mana pun Anda melangkah</>,
    utilityDescription:'Satu kartu bisa menjadi poros deck, melengkapi koleksi, atau membalikkan jalannya laga. Pantau versi cetak, peran deck, dan riwayat koleksi dalam satu tempat.',
    explorePrintings:'Jelajahi versi cetak',
    explorePrintingsSub:'Temukan versi rilis EN atau JP secara akurat',
    buildDeck:'Susun deck',
    buildDeckSub:'Rancang daftar kartu dari data live terkini',
    trackVault:'Kelola koleksi Anda',
    trackVaultSub:'Simpan kartu reguler dan slab gradasi bersamaan',
    featuredEyebrow:'BARU SAJA DIKATALOGKAN',
    featuredTitle:'Jelajahi koleksi',
    viewAllCards:'Lihat semua kartu',
    marqueeLabel:'Kartu yang baru saja dikatalogkan',
    marketEyebrow:'MARKET KARTU YANG LEBIH SEDERHANA',
    marketTitle:<>Temukan kartunya<br/>Tanpa kerumitan</>,
    marketDescription:'Telusuri listing berdasarkan versi cetak spesifik yang Anda koleksi. Informasi kondisi, bahasa, dan penjual yang transparan - tanpa tampilan bursa yang rumit.',
    browseMarket:'Buka Market',
    wantedTag:'DICARI',
    completeDeck:'Lengkapi deck',
    completeDeckDesc:'Cocokkan listing dengan kartu yang Anda butuhkan.',
    collectTag:'KOLEKSI',
    rawGraded:'Reguler & slab',
    rawGradedDesc:'Satu katalog terpadu untuk kartu reguler dan slab.',
    playTag:'TANDING',
    seeFit:'Ketahui perannya',
    seeFitDesc:'Buka listing dan lihat kecocokannya di dalam deck.',
  }:{
    heroEyebrow:'ONE PIECE CARD GAME',
    title:<>Know the card.<br/><em>Own the match.</em></>,
    description:'Trace every printing. Build the deck. Make the next move.',
    cards:'Explore cards', arena:'Enter Arena', identities:'Card identities', printings:'Printings tracked', languages:'Card languages',
    leftName:'Recorded matches', rightName:'Explore the meta', pause:'Pause motion', resume:'Resume motion',
    utilityEyebrow:'A CONNECTED CARD LIFE',
    utilityTitle:<>Start with one card.<br/>Go wherever it takes you.</>,
    utilityDescription:'A card can anchor a deck, complete a collection, or swing a match. Keep its printings, deck roles, and collection history in one place.',
    explorePrintings:'Explore printings',
    explorePrintingsSub:'Find an exact EN or JP version',
    buildDeck:'Build a deck',
    buildDeckSub:'Shape a list from live card data',
    trackVault:'Track your Vault',
    trackVaultSub:'Keep raw cards and slabs together',
    featuredEyebrow:'RECENTLY CATALOGUED',
    featuredTitle:'Explore the collection',
    viewAllCards:'View all cards',
    marqueeLabel:'Recently catalogued cards',
    marketEyebrow:'THE MARKET, SIMPLIFIED',
    marketTitle:<>Find the card.<br/>Skip the clutter.</>,
    marketDescription:'Browse listings by the exact printing you collect. Clear condition, language, and seller information - no trading-floor dashboard.',
    browseMarket:'Browse Market',
    wantedTag:'WANTED',
    completeDeck:'Complete a deck',
    completeDeckDesc:'Match listings to the cards you are missing.',
    collectTag:'COLLECT',
    rawGraded:'Raw & graded',
    rawGradedDesc:'Keep one catalogue for cards and slabs.',
    playTag:'PLAY',
    seeFit:'See where it fits',
    seeFitDesc:'Open a listing and jump to deck use.',
  };
  const pokemonCopy=language==='ID'?{
    heroEyebrow:'KARTU POKÉMON TCG',title:<>Temukan kartu<br/><em>incaranmu</em></>,description:'Jelajahi ilustrasi Pokémon, bandingkan versi kartu, dan catat koleksimu.',cards:'Jelajahi kartu',arena:'Lihat set',identities:'Kartu',printings:'Versi cetak',languages:'Bahasa',leftName:'Kartu set terbaru',rightName:'Cetakan langka',pause:'Jeda gerak',resume:'Lanjutkan gerak',utilityEyebrow:'KATALOG KARTU POKÉMON',utilityTitle:<>Cari kartunya<br/>Simpan versi yang tepat</>,utilityDescription:'Temukan kartu berdasarkan nama, nomor, set, bahasa, atau ilustrator. Simpan versi cetak yang Anda miliki di Vault.',explorePrintings:'Jelajahi katalog',explorePrintingsSub:'Cari nama, nomor, set, dan ilustrator',buildDeck:'Jelajahi set',buildDeckSub:'Lihat kartu dari setiap rilisan',trackVault:'Kelola Vault',trackVaultSub:'Simpan kartu Pokémon dan slab',featuredEyebrow:'KARTU DI KATALOG',featuredTitle:'Jelajahi kartu Pokémon',viewAllCards:'Lihat katalog',marqueeLabel:'Kartu Pokémon',marketEyebrow:'BELI DAN JUAL KARTU',marketTitle:<>Temukan kartu<br/>Pilih versi yang tepat</>,marketDescription:'Jelajahi listing berdasarkan bahasa, set, dan versi cetak. Beli kartu atau pasang listing dari Vault.',browseMarket:'Buka Market',wantedTag:'CARI',completeDeck:'Temukan kartu',completeDeckDesc:'Telusuri kartu yang sedang dijual.',collectTag:'SIMPAN',rawGraded:'Kartu & slab',rawGradedDesc:'Kelola seluruh koleksi di Vault.',playTag:'JUAL',seeFit:'Pasang listing',seeFitDesc:'Pilih kartu langsung dari Vault.'
  }:{heroEyebrow:'POKÉMON TCG',title:<>Find your next<br/><em>chase card</em></>,description:'Explore Pokémon artwork, compare printings, and keep track of your collection.',cards:'Explore cards',arena:'Browse sets',identities:'Cards',printings:'Printings',languages:'Languages',leftName:'Latest set cards',rightName:'Rare printings',pause:'Pause motion',resume:'Resume motion',utilityEyebrow:'THE POKÉMON CARD CATALOG',utilityTitle:<>Find the card.<br/>Keep the right printing.</>,utilityDescription:'Search by name, number, set, language, or illustrator. Save the exact printing you own to your Vault.',explorePrintings:'Browse the catalog',explorePrintingsSub:'Search by name, number, set, or illustrator',buildDeck:'Browse sets',buildDeckSub:'See the cards in each release',trackVault:'Manage your Vault',trackVaultSub:'Keep Pokémon cards and slabs together',featuredEyebrow:'IN THE CATALOG',featuredTitle:'Explore Pokémon cards',viewAllCards:'View the catalog',marqueeLabel:'Pokémon cards',marketEyebrow:'BUY AND SELL CARDS',marketTitle:<>Find the card.<br/>Choose the right printing.</>,marketDescription:'Browse listings by language, set, and printing. Buy a card or create a listing from your Vault.',browseMarket:'Browse Market',wantedTag:'BUY',completeDeck:'Find a card',completeDeckDesc:'Browse cards currently listed for sale.',collectTag:'KEEP',rawGraded:'Cards & slabs',rawGradedDesc:'Manage your collection in one Vault.',playTag:'SELL',seeFit:'Create a listing',seeFitDesc:'Choose cards directly from your Vault.'};
  const copy=pokemon?pokemonCopy:onePieceCopy;
  function moveHero(event:React.PointerEvent<HTMLElement>){if(motionPaused||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const rect=event.currentTarget.getBoundingClientRect();const x=((event.clientX-rect.left)/rect.width-.5)*10;const y=((event.clientY-rect.top)/rect.height-.5)*10;event.currentTarget.style.setProperty('--hero-x',`${x.toFixed(2)}px`);event.currentTarget.style.setProperty('--hero-y',`${y.toFixed(2)}px`)}
  function resetHero(){heroRef.current?.style.setProperty('--hero-x','0px');heroRef.current?.style.setProperty('--hero-y','0px')}
  const localize=(href:string)=>language==='ID'?`/id${href}`:href;
  const cardHref=(card:Card&{gameSlug?:string})=>pokemon?localize(`/pokemon/cards?${new URLSearchParams({set:card.setCode??'',number:(card.localCardNumber??card.printingCode??card.code).replace(/_p\d+$/i,''),lang:card.language??'EN'})}`):localize(`/cards/${card.code}`);
  const libraryHref=localize(pokemon?'/pokemon/cards':'/cards');
  const setsHref=localize(pokemon?'/pokemon/sets':'/sets');
  const marketHref=localize(pokemon?'/market?game=pokemon':'/market');
  const vaultHref=localize(pokemon?'/vault?game=pokemon':'/vault');
  return <main ref={mainRef} className={`home-page${pokemon?' is-pokemon':''}`}>
    {!preloaderDone&&(pokemon
      ?<div ref={preloaderRef} className="home-preloader is-pokemon" data-preloader aria-hidden="true"><div className="home-preloader-half home-preloader-half-top"/><div className="home-preloader-half home-preloader-half-bottom"/><div className="home-preloader-band"/><div className="home-preloader-ring"><span className="home-preloader-mark"><VivreMark size={34}/></span></div></div>
      :<div ref={preloaderRef} className="home-preloader is-one-piece" data-preloader aria-hidden="true"><div className="home-preloader-inner"><span className="home-preloader-mark"><VivreMark size={64}/></span><span className="home-preloader-word">VivrePlay</span><svg className="home-preloader-route" viewBox="0 0 224 28" width="224" height="28" fill="none"><path className="home-preloader-route-line" d="M2 20C28 4 50 4 78 16S136 27 166 13 192 7 202 12" pathLength="1" strokeDasharray="1" strokeDashoffset="1" strokeWidth="2" strokeLinecap="round"/><g className="home-preloader-x"><path className="home-preloader-x-1" d="M204 6L216 18" pathLength="1" strokeDasharray="1" strokeDashoffset="1" strokeWidth="2.4" strokeLinecap="round"/><path className="home-preloader-x-2" d="M216 6L204 18" pathLength="1" strokeDasharray="1" strokeDashoffset="1" strokeWidth="2.4" strokeLinecap="round"/></g></svg></div></div>)}
    <section ref={heroRef} className={`home-hero ${motionPaused?'motion-paused':''}`} onPointerMove={moveHero} onPointerLeave={resetHero}>
      {!pokemon&&<picture className="home-hero-map"><source media="(max-width: 700px)" srcSet="/assets/one-piece-header-bg-mobile.webp"/><img src="/assets/one-piece-header-bg.webp" alt="" width="1920" height="1400" fetchPriority="high" decoding="async"/></picture>}
      <div className="hero-printings hero-duel hero-duel-left" aria-label={copy.leftName}>{leaders[2]&&<Link href={cardHref(leaders[2])} className="hero-card hero-card-0"><CardArt card={leaders[2]} imageWidth={360}/><small>{pokemon?leaders[2].name:leaders[2].code}</small></Link>}{leaders[3]&&<Link href={cardHref(leaders[3])} className="hero-card hero-card-2"><CardArt card={leaders[3]} imageWidth={360}/><small>{pokemon?leaders[3].name:leaders[3].code}</small></Link>}{!heroCardsReady&&<div className="hero-card-skeletons" aria-hidden="true"><i/><i/></div>}<Link href={pokemon?libraryHref:localize('/meta')} className="hero-matchup"><span>{copy.leftName}</span><ArrowUpRight size={17}/></Link></div>
      <div className="home-hero-copy"><h1>{copy.title}</h1><p>{copy.description}</p><div className="hero-actions"><Link className="button" href={libraryHref}><Library size={16}/>{copy.cards}</Link><Link className="text-action" href={pokemon?setsHref:localize('/play')}><CirclePlay size={16}/>{copy.arena}</Link></div></div>
      <div className="hero-printings hero-duel hero-duel-right" aria-label={copy.rightName}>{leaders[0]&&<Link href={cardHref(leaders[0])} className="hero-card hero-card-1"><CardArt card={leaders[0]} imageWidth={360}/><small>{pokemon?leaders[0].name:leaders[0].code}</small></Link>}{leaders[1]&&<Link href={cardHref(leaders[1])} className="hero-card hero-card-3"><CardArt card={leaders[1]} imageWidth={360}/><small>{pokemon?leaders[1].name:leaders[1].code}</small></Link>}{!heroCardsReady&&<><div className="hero-card-skeletons" aria-hidden="true"><i/><i/></div><span className="sr-only" role="status">{language==='ID'?'Memuat kartu':'Loading cards'}</span></>}<Link href={pokemon?libraryHref:localize('/meta')} className="hero-matchup"><span>{copy.rightName}</span><ArrowUpRight size={17}/></Link><button type="button" className="hero-motion-toggle" onClick={()=>setMotionPaused(value=>!value)} aria-pressed={motionPaused} aria-label={motionPaused?copy.resume:copy.pause}>{motionPaused?<Play size={14}/>:<Pause size={14}/>}</button></div>
    </section>
    <section className="home-utility home-reveal"><div><p className="eyebrow">{copy.utilityEyebrow}</p><h2>{copy.utilityTitle}</h2><p>{copy.utilityDescription}</p></div><div className="utility-links"><Link href={libraryHref}><Layers3 size={20}/><span><b>{copy.explorePrintings}</b><small>{copy.explorePrintingsSub}</small></span><ArrowUpRight size={16}/></Link><Link href={pokemon?setsHref:localize('/decks/builder')}><Swords size={20}/><span><b>{copy.buildDeck}</b><small>{copy.buildDeckSub}</small></span><ArrowUpRight size={16}/></Link><Link href={vaultHref}><BadgeCheck size={20}/><span><b>{copy.trackVault}</b><small>{copy.trackVaultSub}</small></span><ArrowUpRight size={16}/></Link></div></section>
    <section className="home-featured home-reveal"><div className="section-heading"><div><p className="eyebrow">{copy.featuredEyebrow}</p><h2>{copy.featuredTitle}</h2></div><Link className="text-action" href={libraryHref}>{copy.viewAllCards} <ArrowUpRight size={15}/></Link></div><div className="home-card-marquee" aria-label={copy.marqueeLabel}><div className="home-card-track">{[...cards.slice(0,8),...cards.slice(0,8)].map((card,index)=><Link href={cardHref(card)} key={`${card.id}-${index}`} aria-label={`${language==='ID'?'Buka':'Open'} ${card.name}`}><CardArt card={card} imageWidth={360}/></Link>)}</div></div></section>
    {pokemon?<PokemonHomeSets language={pokemonLanguage} locale={language}/>:<SetsExperience compact/>}
    <section className={`home-market home-reveal${pokemon?' home-market-pokemon':''}`}><div className="market-copy"><p className="eyebrow">{copy.marketEyebrow}</p><h2>{copy.marketTitle}</h2><p>{copy.marketDescription}</p><Link className="button" href={marketHref}><ShoppingBag size={16}/>{copy.browseMarket}</Link></div><div className="market-board"><div><small>{copy.wantedTag}</small><b>{copy.completeDeck}</b><span>{copy.completeDeckDesc}</span></div><div><small>{copy.collectTag}</small><b>{copy.rawGraded}</b><span>{copy.rawGradedDesc}</span></div><div><small>{copy.playTag}</small><b>{copy.seeFit}</b><span>{copy.seeFitDesc}</span></div></div></section>
  </main>;
}
