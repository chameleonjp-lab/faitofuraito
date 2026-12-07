import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRankingService,RANKING_PENDING_STORAGE_KEY} from '../src/ranking';
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
test('staged guests do not feed the legacy outbox, including on finish or durability failure',async()=>{
 let next=1;const disk=new Map<string,string>(), seen:any[]=[], network:string[]=[];
 const opts={
  idFactory:()=>id(next++),
  now:()=>new Date('2026-12-06T14:59:59Z'),
  storage:{getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,v:string)=>{disk.set(key,v)}},
  fetch:async(url:RequestInfo|URL)=>{network.push(String(url));return new Response('[]',{status:503});},
  stagedGuestStart:{accepts:()=>true,record:async(e:unknown)=>{seen.push(e);if(seen.length===2)throw Error('quota');return true;},
    isCounted:async(s:string)=>s===id(1)}
 };
 const r=createRankingService(opts);
 const a=r.beginPlay({mode:'normal'});const b=r.beginPlay({mode:'easy'});
 await new Promise(x=>setImmediate(x));
 assert.equal(a.startId,id(1));assert.equal(b.startId,id(2));
 assert.equal(disk.has(RANKING_PENDING_STORAGE_KEY),false);
 assert.deepEqual(seen.map(e=>[e.startId,e.gameSlug,e.startedAt]),[[id(1),'faitofuraito_normal',Date.parse('2026-12-06T14:59:59Z')],[id(2),'faitofuraito_easy',Date.parse('2026-12-06T14:59:59Z')]]);
 assert.equal((await r.finishPlay(a,{score:0,resultType:'retire',reachedWave:1})).state,'unranked');
 assert.equal((await r.finishPlay(b,{score:0,resultType:'retire',reachedWave:1})).state,'local_unrecorded');
 assert.equal(network.length,0);
 r.beginPlay({mode:'normal',displayName:'Fixture'});
 await r.retryPending();
 assert.ok(network.some(u=>u.endsWith('start_game_play_v1')));
 assert.ok(!network.some(u=>u.endsWith('start_faitofuraito_guest_play_v1')));
});
