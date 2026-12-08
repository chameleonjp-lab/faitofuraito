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
