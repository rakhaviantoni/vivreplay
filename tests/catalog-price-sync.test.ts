import test from 'node:test';
import assert from 'node:assert/strict';
import {mapYuyuteiPrices,pickTcgplayerPrices,stableId,tcgplayerFinishRank,yuyuteiVersion} from '../lib/server/catalog-price-sync';
import {plainText} from '../lib/plain-text';

test('TCGplayer prices prefer the base finish over reverse holo',()=>{
  const byProduct=new Map([['100',['printing-a']],['200',['printing-b']]]);
  const best=pickTcgplayerPrices([
    {productId:100,subTypeName:'Reverse Holofoil',marketPrice:2.5},
    {productId:100,subTypeName:'Normal',marketPrice:0.4},
    {productId:200,subTypeName:'Holofoil',marketPrice:12},
    {productId:300,subTypeName:'Normal',marketPrice:9},
  ],byProduct);
  assert.equal(best.get('printing-a')?.amount,0.4);
  assert.equal(best.get('printing-b')?.amount,12);
  assert.equal(best.size,2);
});

test('TCGplayer prices fall back to mid price and skip empty prices',()=>{
  const best=pickTcgplayerPrices([
    {productId:1,subTypeName:'Normal',marketPrice:null,midPrice:3},
    {productId:2,subTypeName:'Normal',marketPrice:0,midPrice:null},
  ],new Map([['1',['a']],['2',['b']]]));
  assert.equal(best.get('a')?.amount,3);
  assert.equal(best.has('b'),false);
  assert.ok(tcgplayerFinishRank('Normal')<tcgplayerFinishRank('Reverse Holofoil'));
});

test('Yuyutei versions follow the set code rules',()=>{
  assert.equal(yuyuteiVersion('OP-01'),'op01');
  assert.equal(yuyuteiVersion('EB02'),'eb02');
  assert.equal(yuyuteiVersion('PRB-1'),'prb01');
  assert.equal(yuyuteiVersion('P'),'p');
  assert.equal(yuyuteiVersion('XYZ'),null);
});

test('Yuyutei listings map standard and parallel printings in order',()=>{
  const catalog=[
    {id:'std',printing_code:'OP01-001',variant:'Standard',set_code:'OP01',release_date:null,identity_code:'OP01-001'},
    {id:'p2',printing_code:'OP01-001_p2',variant:'Alt art - OP01 - p2',set_code:'OP01',release_date:null,identity_code:'OP01-001'},
    {id:'p1',printing_code:'OP01-001_p1',variant:'Alt art - OP01 - p1',set_code:'OP01',release_date:null,identity_code:'OP01-001'},
  ];
  const matches=mapYuyuteiPrices(catalog,[
    {card_code:'OP01-001',card_name:'Zoro',price:500,card_url:'https://yuyu-tei.jp/a',version:'op01'},
    {card_code:'OP01-001',card_name:'Zoro パラレル',price:9000,card_url:'https://yuyu-tei.jp/b',version:'op01'},
    {card_code:'OP01-001',card_name:'Zoro',price:1,card_url:'https://evil.example/c',version:'op01'},
  ]);
  assert.equal(matches.get('std')?.price,500);
  assert.equal(matches.get('p1')?.price,9000);
  assert.equal(matches.has('p2'),false);
});

test('stable ids are deterministic UUIDs',async()=>{
  const first=await stableId('price:x:2026-12-31');
  assert.equal(first,await stableId('price:x:2026-12-31'));
  assert.match(first,/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('plain text removes em dashes and middle dots',()=>{
  assert.equal(plainText('Rotom Dex—Poké Finder Mode'),'Rotom Dex - Poké Finder Mode');
  assert.equal(plainText('Alt art · EB01 · p1'),'Alt art, EB01, p1');
});
