// The compact envelope removes repeated field names, not receipt evidence.
const modes = ['faitofuraito_normal','faitofuraito_easy'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const version='faitofuraito-web-20260929-02';
export function encodeGuestCompact({p_receipts}) {
 if(!Array.isArray(p_receipts)||p_receipts.length<1||p_receipts.length>12)throw TypeError('invalid packet size');
 const distinct=new Set();
 const p_rows=p_receipts.map(e=>{
  const m=modes.indexOf(e.game_slug);
  if(m<0||typeof e.start_id!=='string'||!uuid.test(e.start_id)||distinct.has(e.start_id)||e.display_name!==null||
      e.client_version!==version||typeof e.play_day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(e.play_day))
    throw TypeError('invalid guest receipt');
  distinct.add(e.start_id);return [e.start_id,m,e.play_day];
 });
 return {p_version:version,p_rows};
}
export function decodeGuestCompact(request,reply) {
 if(reply?.status==='disabled'||reply?.status==='retry')return {status:reply.status,retry_after_seconds:reply.retry_after_seconds};
 if(reply?.status!=='processed'||!Array.isArray(reply.rows)||reply.rows.length!==request.p_rows.length)return {status:'retry'};
 // Reject any correlation failure without acknowledging a different record.
 const items={};
 const acceptedIds=new Set();
 for(const [i,tuple] of reply.rows.entries()){
  const [id,m]=request.p_rows[i];
  if(!Array.isArray(tuple)||tuple[1]!==id||tuple[2]!==m)return {status:'retry'};
  if(tuple[0]===0&&tuple.length===5&&typeof tuple[3]==='string'&&uuid.test(tuple[3])&&typeof tuple[4]==='boolean'){
   const canonicalId=tuple[3].toLowerCase();
   // One canonical play can prove only one start in a packet.
   if(acceptedIds.has(canonicalId))return {status:'retry'};
   acceptedIds.add(canonicalId);
   items[i+1]={status:'accepted',accepted:true,start_id:id,game_slug:modes[m],play_id:tuple[3],duplicate:tuple[4]};
  }else if(tuple[0]===1&&tuple.length===4&&Number.isInteger(tuple[3])&&tuple[3]>=1&&tuple[3]<=600){
   items[i+1]={status:'retry',retry_after_seconds:tuple[3]};
  }else if(tuple[0]===2&&tuple.length===4&&['invalid_receipt','start_id_conflict','invalid_input','required_input_missing'].includes(tuple[3])){
   items[i+1]={status:'rejected',reason:tuple[3]};
  }else return {status:'retry'};
 }
 return {status:'processed',items};
}
