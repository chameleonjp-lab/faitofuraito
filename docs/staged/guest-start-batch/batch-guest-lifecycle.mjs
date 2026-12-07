const prefix='faitofuraito.start-batch-guest-journal.v1.';
const idValid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const slugs=new Set(['faitofuraito_normal','faitofuraito_easy']);
function normalize(r){
 const {startId,gameSlug,clientVersion,startedAt}=r??{};
 if(typeof startId!=='string'||!idValid.test(startId)||!slugs.has(gameSlug)||
   typeof clientVersion!=='string'||clientVersion.length<1||clientVersion.length>80||clientVersion.trim()!==clientVersion||
   !Number.isSafeInteger(startedAt)||startedAt<0||startedAt>8640000000000000)return null;
 return {startId,gameSlug,clientVersion,startedAt};
}
export function createGuestStartLifecycle({win,doc,core,enabled=false,
 now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,onError=()=>{}}){
 const memory=new Map();
 let task=null, wantsRun=false,wantsExit=false,timer=null,closed=false;
 function readJournal(){
  try{
   const s=win.localStorage;
   for(const key of Array.from({length:s.length},(_,i)=>s.key(i))){
    if(!key?.startsWith(prefix))continue;
    try{
     const raw=s.getItem(key), r=normalize(JSON.parse(raw));
     if(r&&key===prefix+r.startId && !memory.has(r.startId))memory.set(r.startId,{r,raw});
    }catch{/* Unknown keys remain untouched. */}
   }
  }catch(error){onError(error);}
 }
 const forget=(id,raw)=>{
  try{const s=win.localStorage,key=prefix+id;if(s.getItem(key)===raw)s.removeItem(key);}
  catch(error){onError(error);}
 };
 function cancel(){if(timer!==null)clearTimer(timer);timer=null;}
 function schedule(at){
  cancel();
  if(at!==null&&!closed)timer=setTimer(()=>{timer=null;wake();},Math.max(1,at-now()));
 }
 function wake({exit=false}={}){
  if(closed)return Promise.resolve();
  wantsRun=true;wantsExit||=exit;
  if(task)return task;
  cancel();
  task=Promise.resolve().then(async()=>{
   do{
    wantsRun=false;
    readJournal();
    let failed=false;
    for(const [id,{r,raw}] of memory){
     try{
      if(!await core.restore(r)&&!await core.has(id))continue;
      memory.delete(id);forget(id,raw);
     }catch(error){failed=true;onError(error);}
    }
    const early=wantsExit;
    wantsExit=false;
    let next=null;
    try{
     if(win.navigator?.onLine!==false){
      await core.flush({early});
      next=await core.nextWake();
     }
    }catch(error){failed=true;onError(error);}
    if(failed)next=Math.min(next??Infinity,now()+60000);
    if(!wantsRun)schedule(next);
   }while(wantsRun&&!closed);
  }).finally(()=>{task=null;if(wantsRun&&!closed)void wake();});
  return task;
 }
 const resume=()=>void wake(),exit=()=>void wake({exit:true});
 const visibility=()=>{if(doc.visibilityState==='hidden')exit();else resume();};
 win.addEventListener('online',resume);
 win.addEventListener('pageshow',resume);
 win.addEventListener('pagehide',exit);
 doc.addEventListener('visibilitychange',visibility);
 void wake();
 return {
  record(input){
   if(!enabled||closed)return Promise.resolve(false);
   const r=normalize(input);
   if(!r)return Promise.reject(TypeError('invalid guest start'));
   const raw=JSON.stringify(r),existing=memory.get(r.startId);
   if(existing&&existing.raw!==raw)return Promise.reject(Error('immutable start conflict'));
   let journaled=false;
   try{
    const s=win.localStorage,key=prefix+r.startId,prior=s.getItem(key);
    if(prior!==null&&prior!==raw)return Promise.reject(Error('journal identity conflict'));
    if(prior===null)s.setItem(key,raw);
    journaled=s.getItem(key)===raw;
   }catch(error){onError(error);}
   memory.set(r.startId,{r,raw});
   return wake().then(()=>journaled||core.has(r.startId));
  },
  wake,
  isCounted:core.isCounted,
  dispose(){
   closed=true;cancel();
   win.removeEventListener('online',resume);win.removeEventListener('pageshow',resume);win.removeEventListener('pagehide',exit);
   doc.removeEventListener('visibilitychange',visibility);
  }
 };
}
