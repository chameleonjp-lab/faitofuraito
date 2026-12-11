import {requestBody,resolveStart} from './receipt-route.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const activeSlugs=new Set(['faitofuraito_normal','faitofuraito_easy']);
const tokyo=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'});
const minute=60_000,lease=30_000,sendDeadline=8_000;
const supportedMode=(slug)=>activeSlugs.has(slug);
// These control rows have no due field, so the receipts index never emits them.
const pacingKey=slug=>'control:anonymous-start-pacing:'+slug;
const pacingAt=row=>Math.max(row?.leaseUntil??0,row?.nextAt??0);
export function createGuestStartBatch({store,send,newToken,now=Date.now,allocate=false,drain=allocate,
  setDeadlineTimer=setTimeout,clearDeadlineTimer=clearTimeout}) {
  async function storeReceipt(input){
    const {startId,gameSlug,clientVersion,startedAt}=input;
    if(!UUID.test(startId)||!supportedMode(gameSlug)||!Number.isSafeInteger(startedAt)||startedAt<0||startedAt>8640000000000000||
       typeof clientVersion!=='string'||clientVersion.length<1||clientVersion.length>80||clientVersion.trim()!==clientVersion||
       input.displayName!=null)throw TypeError('invalid anonymous start');
    const playDay=tokyo.format(startedAt);
    return store.write(async tx=>{
      const old=await tx.get(startId);
      if(old){
        if(old.gameSlug!==gameSlug||old.startedAt!==startedAt||old.clientVersion!==clientVersion)
          throw new Error('start ID has a different immutable payload');
        return false;
      }
      await tx.put({startId,gameSlug,clientVersion,startedAt,playDay,transport:'batch',displayName:null,playId:null,
        due:now()+minute,attempts:0,lease:null,terminal:false});
      return true;
    });
  }
  async function flush({early=false}={}){
    if(!drain)return 0;
    const claim=await store.write(async tx=>{
      const t=now(),token=newToken();
      if(!UUID.test(token))throw Error('invalid lease token');
      const pace=new Map();
      for(const slug of activeSlugs) pace.set(slug, await tx.get(pacingKey(slug)));
      const rows=(await tx.pending()).filter(e=>supportedMode(e.gameSlug)&&pacingAt(pace.get(e.gameSlug))<=t&&
        !e.playId&&!e.terminal&&(e.due<=t||(early&&!e.attempts))&&!(e.lease?.until>t))
        .sort((a,b)=>a.due-b.due||a.startId.localeCompare(b.startId)).slice(0,12);
      const modes=new Set(rows.map(row=>row.gameSlug));
      for(const slug of modes) await tx.put({startId:pacingKey(slug),nextAt:pace.get(slug)?.nextAt??0,leaseToken:token,leaseUntil:t+lease});
      for(const e of rows){e.lease={token,until:t+lease};await tx.put(e);}
      return {rows,token,modes};
    });
    if(!claim.rows.length)return 0;
    let reply;
    // Bound the whole response (including the body) before the lease expires.
    // A transport that ignores cancellation still cannot hold the outbox.
    const controller=typeof AbortController==='function'?new AbortController():null;
    let alarm;
    try{
      const deadline=new Promise((_, reject)=>{
        alarm=setDeadlineTimer(()=>{
          reject(Error('start batch response deadline'));
          controller?.abort();
        },sendDeadline);
      });
      reply=await Promise.race([deadline,send(requestBody(claim.rows),{signal:controller?.signal})]);
    }catch{reply=null;}
    finally{if(alarm!==undefined)clearDeadlineTimer(alarm);}
    if(reply?.status==='processed'){
      const acceptedIds=new Set();
      for(const [i,row] of claim.rows.entries()){
        const outcome=resolveStart(row,reply.items?.[String(i+1)]);
        if(outcome.disposition!=='guest-count-confirmed') continue;
        if(acceptedIds.has(outcome.entry.playId)){
          // No prefix is verified if one canonical play is assigned to two starts.
          reply=null;
          break;
        }
        acceptedIds.add(outcome.entry.playId);
      }
    }
    return store.write(async tx=>{
      let completed=0;
      const modeWaits=new Map();
      for(const [i,candidate] of claim.rows.entries()){
        const saved=await tx.get(candidate.startId);
        if(!saved||saved.lease?.token!==claim.token||saved.playId||saved.terminal) continue;
        const outcome=reply?.status==='processed'?reply?.items?.[String(i+1)]:null;
        const disposition=resolveStart(saved,outcome);
        const t=now();
        if(disposition.disposition==='guest-count-confirmed'){
          await tx.put({...disposition.entry,lease:null,due:null});completed++;
          modeWaits.set(saved.gameSlug,Math.max(modeWaits.get(saved.gameSlug)??0,t+minute));
        }else if(disposition.disposition==='quarantine'&&['invalid_receipt','start_id_conflict','invalid_input','required_input_missing'].includes(outcome?.reason)){
          // Keep the original record and reason. No fallback or new ID.
          await tx.put({...saved,lease:null,terminal:true,error:outcome.reason,due:null});
        }else{
          const wait=outcome?.retry_after_seconds??reply?.retry_after_seconds;
          const delay=Number.isInteger(wait)&&wait>0&&wait<=600?wait*1000:0;
          const due=t+Math.max(delay,minute*Math.min(8,2**(saved.attempts+1)));
          modeWaits.set(saved.gameSlug,Math.max(modeWaits.get(saved.gameSlug)??0,due));
          await tx.put({...saved,lease:null,attempts:saved.attempts+1,due});
        }
      }
      for(const slug of claim.modes){
        const control=await tx.get(pacingKey(slug));
        if(control?.leaseToken!==claim.token)continue;
        await tx.put({...control,leaseToken:null,leaseUntil:0,
          nextAt:Math.max(control.nextAt??0,modeWaits.get(slug)??0)});
      }
      return completed;
    });
  }
  const record = input => allocate ? storeReceipt(input) : Promise.resolve(false);
  // Restoration is only used with previously owned entries read from the
  // separate journal; new acquisition stays off if rollout is stopped.
  const restore = input => (allocate||drain)?storeReceipt(input):Promise.resolve(false);
  const has = id => store.write(async tx=>Boolean(await tx.get(id)));
  const isCounted = id => store.write(async tx=>Boolean((await tx.get(id))?.playId));
  async function nextWake(){
    if(!drain)return null;
    return store.write(async tx=>{
      const pace=new Map();
      for(const slug of activeSlugs) pace.set(slug,await tx.get(pacingKey(slug)));
      const due=(await tx.pending()).filter(x=>supportedMode(x.gameSlug)&&!x.terminal&&!x.playId&&x.due!==null)
        .map(x=>Math.max(x.due,x.lease?.until??0,pacingAt(pace.get(x.gameSlug))));
      return due.length?due.reduce((a,b)=>Math.min(a,b)):null;
    });
  }
  return {record,restore,has,isCounted,flush,nextWake};
}

