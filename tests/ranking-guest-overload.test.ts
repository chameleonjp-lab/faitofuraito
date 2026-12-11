import assert from 'node:assert/strict';
import test from 'node:test';
import { createRankingService, RANKING_MODES, type StorageLike } from '../src/ranking';

for (const mode of ['normal','easy'] as const) {
  test(`anonymous ${mode}: retirement, retry and reopen cannot shorten the gateway wait`, async () => {
    const disk = new Map<string,string>();
    const storage: StorageLike = {getItem:key=>disk.get(key)??null,setItem:(key,value)=>{disk.set(key,value);}};
    const base = Date.parse('2026-12-11T23:59:59+09:00');
    let now = base, sequence = 0, ready = false;
    const packets: Record<string,unknown>[] = [];
    const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12,'0')}`;
    const fetch: typeof globalThis.fetch = async (resource, init) => {
      assert.ok(String(resource).startsWith('https://ranking-fixture.test/'));
      assert.ok(String(resource).endsWith('/start_faitofuraito_guest_play_v1'));
      const fields = JSON.parse(String(init?.body));
      packets.push(fields);
      if(!ready) {
        const hint = mode==='normal' ? '600' : new Date(base+600000).toUTCString();
        return new Response('temporarily busy',{status:mode==='normal'?429:503,headers:{'Retry-After':hint}});
      }
      return Response.json({accepted:true,duplicate:false,start_id:fields.p_start_id,game_slug:fields.p_game_slug,play_id:id()});
    };
    const open = () => createRankingService({storage,fetch,idFactory:id,now:()=>new Date(now),supabaseUrl:'https://ranking-fixture.test'});
    const first = open();
    const handle = first.beginPlay({mode});
    for(let i=0;first.getPlayStatus(handle)?.state!=='retryable_failed'&&i<40;i++)await new Promise(r=>setImmediate(r));
    assert.equal(first.getPlayStatus(handle)?.state,'retryable_failed');
    assert.equal(packets.length,1);
    const reopened = open();
    ready = true;
    now += 599999;
    await first.finishPlay(handle,{resultType:'retire',score:0});
    await reopened.retryPending();
    assert.equal(packets.length,1,'both explicit replays obey the saved deadline');
    now++;
    await reopened.retryPending();
    assert.equal(packets.length,2);
    assert.deepEqual(packets[1],packets[0]);
    assert.equal(packets[1].p_game_slug,RANKING_MODES[mode].slug);
    assert.equal(reopened.getPendingStatus().pendingCount,0);
    await reopened.retryPending();
    assert.equal(packets.length,2);
  });
}

test('a stale open tab sees the stored deadline even when the overload body never arrives', async () => {
  const disk = new Map<string,string>();
  const storage: StorageLike = {getItem:key=>disk.get(key)??null,setItem:(key,value)=>{disk.set(key,value);}};
  const at=Date.parse('2026-12-11T23:59:59+09:00');
  let time=at, cancelled=0, requests=0;
  let release=()=>{};
  const blocked = new Promise<void>(done=>{release=done;});
  const attempts: Record<string,unknown>[]=[];
  const fetch:typeof globalThis.fetch=async (url,init)=>{
    assert.ok(String(url).startsWith('https://ranking-fixture.test/'));
    requests++;
    const fields=JSON.parse(String(init?.body));
    attempts.push(fields);
    if(requests===1){
      await blocked;
      return new Response(new ReadableStream({cancel(){cancelled++;}}),{status:503,headers:{'Retry-After':'600'}});
    }
    return Response.json({accepted:true,duplicate:false,start_id:fields.p_start_id,game_slug:fields.p_game_slug,play_id:'00000000-0000-4000-8000-000000000009'});
  };
  const open=()=>createRankingService({storage,fetch,now:()=>new Date(time),supabaseUrl:'https://ranking-fixture.test',timeoutMs:1000});
  const writer=open(), handle=writer.beginPlay({mode:'normal'});
  // This tab read the pending receipt before a delay was written to the shared storage.
  const sibling=open();
  release();
  for(let i=0;writer.getPlayStatus(handle)?.state!=='retryable_failed'&&i<40;i++)await new Promise(r=>setImmediate(r));
  assert.equal(writer.getPlayStatus(handle)?.state,'retryable_failed');
  assert.equal(cancelled,1,'a response header is enough; do not wait for the body');
  time+=599999;
  await sibling.retryPending();
  assert.equal(requests,1);
  time++;
  await sibling.retryPending();
  assert.equal(requests,2);
  assert.deepEqual(attempts[1],attempts[0]);
});

test('a browser left on the same screen retries an expired explicit wait without polling', async () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis,'window');
  const browserEvents = new EventTarget();
  Object.defineProperty(globalThis,'window',{value:browserEvents, configurable:true});
  const disk = new Map<string,string>();
  const storage: StorageLike = {getItem:key=>disk.get(key)??null,setItem:(key,value)=>{disk.set(key,value);}};
  const attempts: Record<string,unknown>[]=[];
  const fetch: typeof globalThis.fetch = async (url,init)=>{
    assert.ok(String(url).startsWith('https://ranking-fixture.test/'));
    const body=JSON.parse(String(init?.body));
    attempts.push(body);
    if(attempts.length===1)return new Response('busy',{status:429,headers:{'Retry-After':'1'}});
    return Response.json({accepted:true,duplicate:false,start_id:body.p_start_id,game_slug:body.p_game_slug,play_id:'00000000-0000-4000-8000-000000000009'});
  };
  try{
    const service=createRankingService({storage,fetch,autoRetryPending:true,supabaseUrl:'https://ranking-fixture.test'});
    const start = service.beginPlay({mode:'easy'});
    for(let i=0; service.getPlayStatus(start)?.state!=='retryable_failed'&&i<40;i++)await new Promise(r=>setImmediate(r));
    assert.equal(service.getPlayStatus(start)?.state,'retryable_failed');
    assert.equal(attempts.length,1);
    const until=Date.now()+1900;
    while(Date.now()<until&&service.getPendingStatus().pendingCount>0)await new Promise(r=>setTimeout(r,30));
    assert.equal(service.getPendingStatus().pendingCount,0,'scheduled wake must not require relaunch or retry controls');
    assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  }finally{
    if(prior)Object.defineProperty(globalThis,'window',prior);
    else Reflect.deleteProperty(globalThis,'window');
  }
});
