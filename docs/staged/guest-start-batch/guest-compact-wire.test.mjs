import {createGuestStartBatch} from './batch-guest-core.mjs';
import {createGuestStartLifecycle} from './batch-guest-lifecycle.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeGuestCompact,decodeGuestCompact} from './guest-compact-wire.mjs';
const ids=[1,2,3,4].map(x=>'11111111-1111-4111-8111-'+String(x).padStart(12,'0'));
const p_receipts=['normal','easy'].map((n,i)=>({start_id:ids[i],game_slug:'faitofuraito_'+n,display_name:null,client_version:'faitofuraito-web-20260929-02',play_day:'2026-12-07'}));
test('compact encoding keeps each identity, original day, mode and the shared version',()=>{
 const w=encodeGuestCompact({p_receipts});
 assert.equal(w.p_version,p_receipts[0].client_version);
 assert.deepEqual(w.p_rows,[[ids[0],0,'2026-12-07'],[ids[1],1,'2026-12-07']]);
 assert.throws(()=>encodeGuestCompact({p_receipts:[p_receipts[0],p_receipts[0]]}),/invalid/);
 assert.throws(()=>encodeGuestCompact({p_receipts:[{...p_receipts[0],display_name:'fixture'}]}),/invalid/);
});
test('only verified IDs and modes can acknowledge a receipt',()=>{
 const w=encodeGuestCompact({p_receipts});
 const ok={status:'processed',rows:[[0,ids[0],0,ids[2],false],[1,ids[1],1,300]]};
 const r=decodeGuestCompact(w,ok);
 assert.equal(r.items[1].play_id,ids[2]);
 assert.equal(r.items[1].game_slug,p_receipts[0].game_slug);
 assert.deepEqual(r.items[2],{status:'retry',retry_after_seconds:300});
 assert.equal(decodeGuestCompact(w,{...ok,rows:ok.rows.toReversed()}).status,'retry');
 assert.equal(decodeGuestCompact(w,{...ok,rows:[[0,ids[0],1,ids[2],false],ok.rows[1]]}).status,'retry');
 assert.equal(decodeGuestCompact(w,{...ok,rows:[]}).status,'retry');
});
test('an accepted play identity cannot acknowledge two different starts',()=>{
 const request=encodeGuestCompact({p_receipts});
 const duplicated={status:'processed',rows:[[0,ids[0],0,ids[2],false],[0,ids[1],1,ids[2],true]]};
 assert.deepEqual(decodeGuestCompact(request,duplicated),{status:'retry'});
 const sameUuid='ab111111-1111-4111-8111-000000000003';
 const caseOnly={status:'processed',rows:[[0,ids[0],0,sameUuid,false],[0,ids[1],1,sameUuid.toUpperCase(),true]]};
 assert.deepEqual(decodeGuestCompact(request,caseOnly),{status:'retry'});
 // A normal retry for just one row still leaves the other valid receipt intact.
 const partial={status:'processed',rows:[[0,ids[0],0,ids[2],false],[1,ids[1],1,60]]};
 assert.deepEqual(decodeGuestCompact(request,partial).items[2],{status:'retry',retry_after_seconds:60});
 const valid={status:'processed',rows:[[0,ids[0],0,ids[2],false],[0,ids[1],1,ids[3],true]]};
 assert.equal(decodeGuestCompact(request,valid).items[2].play_id,ids[3]);
});
test('the outbox does not confirm two starts from one ordinary-format play identity',async()=>{
 const {createGuestStartBatch}=await import('./batch-guest-core.mjs');
 const state=new Map();
 const store={write: async work=>work({
  get:async id=>structuredClone(state.get(id)),
  put:async row=>state.set(row.startId,structuredClone(row)),
  pending:async()=>[...state.values()].filter(x=>x.due!=null).map(x=>structuredClone(x)),
 })};
 let clock=Date.parse('2026-12-08T14:59:59Z'),fixed=false;
 const attempts=[];
 const batch=createGuestStartBatch({store,now:()=>clock,newToken:()=>ids[3],allocate:true,send:async envelope=>{
  attempts.push(envelope);
  return {status:'processed',items:Object.fromEntries(envelope.p_receipts.map((x,i)=>[i+1,{
   status:'accepted',accepted:true,start_id:x.start_id,game_slug:x.game_slug,play_id:fixed?ids[i+2]:ids[2],duplicate:false,
  }]))};
 }});
 for(const item of p_receipts)await batch.record({
  startId:item.start_id,gameSlug:item.game_slug,clientVersion:item.client_version,startedAt:clock,displayName:null,
 });
 clock+=60_001;
 assert.equal(await batch.flush(),0);
 assert.equal(await batch.isCounted(ids[0]),false);
 assert.equal(await batch.isCounted(ids[1]),false);
 fixed=true;
 clock=await batch.nextWake();
 assert.equal(await batch.flush(),2);
 assert.deepEqual(attempts[0],attempts[1]);
 assert.deepEqual(attempts[1].p_receipts.map(x=>x.play_day),['2026-12-08','2026-12-08']);
});

const rollbackId=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
for (const mode of ['normal','easy']) {
  test('disabled allocation drains only a preexisting '+mode+' journal', async()=>{
    const journal=new Map(), disk=new Map(), sent=[];
    let limited=true, now=Date.parse('2026-12-09T14:59:00Z'), token=900;
    let online=false;
    const startedAt=now, gameSlug='faitofuraito_'+mode;
    const entry={startId:rollbackId(1),gameSlug,clientVersion:'fixture',startedAt};
    const setTimer=()=>1, clearTimer=()=>{};
    const open=(enabled, drain)=>{
      const win=new EventTarget(),doc=new EventTarget();
      win.navigator={get onLine(){return online;}};
      win.localStorage={get length(){return journal.size;},key:n=>[...journal.keys()][n],
        getItem:k=>journal.get(k)??null,setItem:(k,v)=>journal.set(k,v),removeItem:k=>journal.delete(k)};
      const core=createGuestStartBatch({allocate:enabled,drain,now:()=>now,newToken:()=>rollbackId(++token),
        store:{write:async work=>{
          if(limited)throw Error('storage temporarily unavailable');
          return work({get:async key=>disk.get(key),put:async row=>disk.set(row.startId,row),
            pending:async()=>[...disk.values()].filter(row=>Number.isFinite(row.due))});
        }},
        send:async ({p_receipts})=>{
          sent.push(...p_receipts);
          return {status:'processed',items:{1:{status:'accepted',accepted:true,
            start_id:rollbackId(1),game_slug:gameSlug,play_id:rollbackId(2),duplicate:false}}};
        }});
      return createGuestStartLifecycle({win,doc,core,enabled,now:()=>now,setTimer,clearTimer});
    };
    const before=open(true,true);
    assert.equal(await before.record(entry),true);
    assert.equal(journal.size,1);
    assert.equal(sent.length,0);
    before.dispose();
    limited=false; online=true; now+=180000;
    const after=open(false,true);
    assert.equal(await after.record({...entry,startId:rollbackId(3),startedAt:now}),false);
    await after.wake();
    assert.equal(sent.length,0);
    now+=60000;
    await after.wake(); await after.wake();
    assert.equal(await after.isCounted(rollbackId(1)),true);
    assert.equal(await after.isCounted(rollbackId(3)),false);
    assert.deepEqual(sent.map(r=>[r.start_id,r.play_day,r.game_slug]),[[rollbackId(1),'2026-12-09',gameSlug]]);
    assert.equal(journal.size,0);
    after.dispose();
  });
}
