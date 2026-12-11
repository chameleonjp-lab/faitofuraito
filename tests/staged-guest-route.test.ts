import '../docs/staged/guest-start-batch/guest-compact-wire.test.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGuestStartBatch} from '../docs/staged/guest-start-batch/batch-guest-core.mjs';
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

test('staged guest cooldown is shared by tabs, without blocking another mode', async () => {
  const disk = new Map(), sent = [];
  const start = Date.parse('2026-12-07T14:59:59Z');
  let now = start, token = 500;
  const store = {write: async work => work({
    get: async key => disk.get(key),
    put: async row => {disk.set(row.startId,row);},
    pending: async () => Array.from(disk.values()).filter(row => Number.isFinite(row.due)),
  })};
  const send = async ({p_receipts}) => {
    sent.push(p_receipts);
    return {status:'processed',items:Object.fromEntries(p_receipts.map((x,i)=>[String(i+1), {
      status:'accepted', accepted:true, start_id:x.start_id, game_slug:x.game_slug,
      play_id:id(1000 + ++token),duplicate:false,
    }]))};
  };
  const open=()=>createGuestStartBatch({store,send,newToken:()=>id(++token),now:()=>now,allocate:true});
  const a=open(),b=open();
  for(let i=1;i<=13;i++) await a.record({
    startId:id(i),gameSlug:'faitofuraito_normal',startedAt:start+i*100,clientVersion:'fixture',
  });
  assert.equal(await a.flush({early:true}),12);
  now=start+1;
  assert.equal(await b.flush({early:true}),0);
  await b.record({startId:id(14),gameSlug:'faitofuraito_easy',startedAt:now,clientVersion:'fixture'});
  assert.equal(await b.flush({early:true}),1);
  assert.deepEqual(sent[1].map(row=>row.game_slug),['faitofuraito_easy']);
  now=start+59_999;
  assert.equal(await open().flush({early:true}),0);
  now=start+60_000;
  assert.equal(await open().flush({early:true}),1);
  assert.equal(sent[2][0].start_id,id(13));
  assert.equal(sent[2][0].play_day,'2026-12-08');
});
test('failed normal-mode handoff shares its server wait with fresh starts without delaying easy',async()=>{
 const disk=new Map(), sent=[];
 const at=Date.parse('2026-12-07T14:59:59Z');
 let now=at, sequence=900, first=true;
 const normal='faitofuraito_normal', easy='faitofuraito_easy';
 const store={write:async work=>work({
  get:async key=>disk.get(key), put:async row=>{disk.set(row.startId,row)},
  pending:async()=>[...disk.values()].filter(row=>Number.isFinite(row.due)),
 })};
 const transport=async ({p_receipts})=>{
  sent.push(p_receipts);
  if(first){first=false;return {status:'retry',retry_after_seconds:180};}
  return {status:'processed',items:Object.fromEntries(p_receipts.map((row,i)=>[String(i+1),{
   status:'accepted',accepted:true,start_id:row.start_id,game_slug:row.game_slug,play_id:id(7000+(++sequence)),duplicate:false,
  }]))};
 };
 const make=()=>createGuestStartBatch({store,send:transport,newToken:()=>id(++sequence),now:()=>now,allocate:true});
 const start=(tab,num,slug)=>tab.record({startId:id(num),gameSlug:slug,startedAt:now,clientVersion:'fixture'});
 const tab=make();await start(tab,1,normal);
 assert.equal(await tab.flush({early:true}),0);
 now=at+1;
 const other=make();await start(other,2,normal);
 assert.equal(await other.flush({early:true}),0);
 assert.equal(sent.length,1);
 await start(other,3,easy);
 assert.equal(await other.flush({early:true}),1);
 assert.deepEqual(sent[1].map(x=>x.game_slug),[easy]);
 now=at+179999;assert.equal(await make().flush({early:true}),0);
 now=at+180000;assert.equal(await make().flush({early:true}),2);
 assert.deepEqual(sent[2].map(x=>x.start_id).sort(),[id(1),id(2)]);
});

test('partial acknowledgement retains the longer mode wait and retries only outstanding valid starts',async()=>{
 const disk=new Map(), seen=[];
 const at=Date.parse('2026-12-07T14:59:59Z'), mode='faitofuraito_normal';
 let time=at, seq=1200;
 const store={write:async work=>work({
  get:async key=>disk.get(key),put:async row=>{disk.set(row.startId,row)},
  pending:async()=>[...disk.values()].filter(row=>Number.isFinite(row.due)),
 })};
 const send=async ({p_receipts})=>{
  seen.push(p_receipts.map(row=>row.start_id));
  return {status:'processed',items:Object.fromEntries(p_receipts.map((r,i)=>{
   const outcome=seen.length===1&&r.start_id===id(2)?{status:'retry',retry_after_seconds:240}:
      seen.length===1&&r.start_id===id(3)?{status:'rejected',reason:'invalid_input'}:
      {status:'accepted',accepted:true,start_id:r.start_id,game_slug:r.game_slug,play_id:id(++seq),duplicate:false};
   return [String(i+1),outcome];
  }))};
 };
 const open=()=>createGuestStartBatch({store,send,newToken:()=>id(++seq),now:()=>time,allocate:true});
 const put=(tab,n)=>tab.record({startId:id(n),gameSlug:mode,startedAt:time,clientVersion:'fixture'});
 const a=open();
 for(const n of [1,2,3])await put(a,n);
 assert.equal(await a.flush({early:true}),1);
 assert.equal(disk.get(id(3)).terminal,true);
 assert.equal(await a.nextWake(),at+240000);
 time=at+1;
 const b=open();await put(b,4);
 time=at+239999;assert.equal(await b.flush({early:true}),0);
 time=at+240000;assert.equal(await b.flush({early:true}),2);
 assert.deepEqual(seen,[[id(1),id(2),id(3)],[id(4),id(2)]]);
 assert.equal(await b.nextWake(),null);
});

for (const mode of ['normal', 'easy'] as const) {
  test(`an offline legacy guest in ${mode} keeps its original route beside a new staged guest`, async () => {
    let number = 0;
    const disk = new Map<string, string>();
    const storage = { getItem: (key: string) => disk.get(key) ?? null,
      setItem: (key: string, value: string) => { disk.set(key, value); } };
    const base = { storage, idFactory: () => id(++number), autoRetryPending: false };
    const older = createRankingService({ ...base, fetch: async () => new Response('{}', { status: 503 }) });
    const pending = older.beginPlay({ mode });
    await older.retryPending();
    assert.ok(storage.getItem(RANKING_PENDING_STORAGE_KEY)?.includes(pending.startId));

    const legacy: Array<[string | undefined, string]> = [];
    const staged: Array<[string, string]> = [];
    const reopened = createRankingService({
      ...base,
      fetch: async (url, request) => {
        const payload = JSON.parse(String(request?.body));
        legacy.push([new URL(String(url)).pathname.split('/').at(-1), payload.p_start_id]);
        return Response.json({ accepted: true, duplicate: false, start_id: payload.p_start_id,
          play_id: id(99), game_slug: payload.p_game_slug, started_at: '2026-12-07T00:00:00Z' });
      },
      stagedGuestStart: {
        accepts: () => true,
        record: async entry => { staged.push([entry.startId, entry.gameSlug]); return true; },
        isCounted: async () => false,
      },
    });
    const fresh = reopened.beginPlay({ mode });
    await reopened.retryPending();

    assert.deepEqual(legacy, [['start_faitofuraito_guest_play_v1', pending.startId]]);
    assert.deepEqual(staged, [[fresh.startId, `faitofuraito_${mode}`]]);
    assert.equal(storage.getItem(RANKING_PENDING_STORAGE_KEY), '[]');
  });
}


test('staged sender releases a hung response before its lease and retries the unchanged receipt',async()=>{
 const at=Date.parse('2026-12-07T14:59:59Z'),disk=new Map(),calls=[];
 let now=at, sequence=60, timeout, late, cleared=0, aborted=false;
 let entered;
 const inReply=new Promise(resolve=>{entered=resolve;});
 const store={write:async fn=>fn({
  get:async key=>disk.get(key), put:async row=>{disk.set(row.startId,row);},
  pending:async()=>[...disk.values()].filter(row=>Number.isFinite(row.due)),
 })};
 const svc=createGuestStartBatch({
  store,now:()=>now,newToken:()=>id(++sequence),allocate:true,
  setDeadlineTimer:(cb,ms)=>{assert.equal(ms,8000);timeout=cb;return 1;},
  clearDeadlineTimer:(key)=>{assert.equal(key,1);cleared++;},
  send:async ({p_receipts},options)=>{
   calls.push(p_receipts);
   const row=p_receipts[0];
   const reply={status:'processed',items:{'1':{status:'accepted',accepted:true,start_id:row.start_id,
    game_slug:row.game_slug,play_id:id(99),duplicate:false}}};
   if(calls.length!==1)return reply;
   options?.signal?.addEventListener('abort',()=>{aborted=true;});
   return new Promise(resolve=>{late=()=>resolve(reply);entered();});
  },
 });
 const startId=id(1);
 await svc.record({startId,gameSlug:'faitofuraito_normal',clientVersion:'fixture',startedAt:at});
 const held=svc.flush({early:true});await inReply;
 if(!timeout){late();await held;assert.fail('stalled transport has no local deadline');}
 now+=8000;timeout();
 assert.equal(await held,0);
 assert.equal(aborted,true);
 assert.equal(cleared,1);
 assert.equal(await svc.isCounted(startId),false);
 late();await Promise.resolve();
 assert.equal(await svc.isCounted(startId),false,'a late result cannot confirm the expired attempt');
 const due=disk.get(startId).due;
 assert.ok(due>now);
 now=due-1;assert.equal(await svc.flush({early:true}),0);assert.equal(calls.length,1);
 now=due;assert.equal(await svc.flush(),1);
 assert.deepEqual(calls[1],calls[0]);
 assert.equal(calls[1][0].play_day,'2026-12-07');
 assert.equal(await svc.isCounted(startId),true);
});
