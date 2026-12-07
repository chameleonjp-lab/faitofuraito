// A different DB is essential: cached clients parse the legacy pending key
// without looking at extra per-row routing fields.
const request=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
export function createGuestBatchStore(indexedDB) {
 let ready;
 const open=()=>ready??=(async()=>{
  const q=indexedDB.open('faitofuraito-start-batch-guest-v1',1);
  q.onupgradeneeded=()=>{
    q.result.createObjectStore('receipts',{keyPath:'startId'}).createIndex('due','due');
  };
  const db=await request(q);
  db.onversionchange=()=>{db.close();ready=undefined;};
  return db;
 })().catch(e=>{ready=undefined;throw e;});
 return {
  async write(work){
   const tx=(await open()).transaction('receipts','readwrite');
   const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error??Error('receipt storage aborted'));});
   const s=tx.objectStore('receipts');
   const value=Promise.resolve().then(()=>work({
    get:id=>request(s.get(id)),
    put:r=>request(s.put(r)),
    pending:()=>request(s.index('due').getAll()),
   })).catch(e=>{try{tx.abort();}catch{}throw e;});
   return (await Promise.all([value,done]))[0];
  },
 };
}
