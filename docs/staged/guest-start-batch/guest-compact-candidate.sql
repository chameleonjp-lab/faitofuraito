-- Optional owner-only wrapper for controlled tests. No client grant, automatic
-- migration, registration or activation. It delegates all counting and locks
-- to the existing guarded candidate; no second counter is created.
begin;
do $guard$
begin
 if (select md5(p.prosrc) from pg_catalog.pg_proc p
     where p.oid=pg_catalog.to_regprocedure('public.faitofuraito_start_batch_v1(jsonb)'))
     is distinct from 'c73c642d3c3a7b891bb0fa9bd0991fac' then
  raise exception 'Fight Flight start batch receiver does not match the reviewed source';
 end if;
end
$guard$;
create function public.faitofuraito_guest_compact_candidate_v1(p_version text,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 entry jsonb;
 n integer;
 mode integer;
 mode_slug text;
 ids text[] := array[]::text[];
 src jsonb := '[]'::jsonb;
 answer jsonb;
 item jsonb;
 compact jsonb := '[]'::jsonb;
 result jsonb;
 i integer;
begin
 if p_version is distinct from 'faitofuraito-web-20260929-02' or jsonb_typeof(p_rows) is distinct from 'array'
    or octet_length(p_rows::text)>2000 then return jsonb_build_object('status','invalid'); end if;
 n:=jsonb_array_length(p_rows);
 if n not between 1 and 12 then return jsonb_build_object('status','invalid'); end if;
 for entry in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(entry) is distinct from 'array' then return jsonb_build_object('status','invalid'); end if;
  if jsonb_array_length(entry)<>3 or jsonb_typeof(entry->0) is distinct from 'string'
     or (entry->>0) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or jsonb_typeof(entry->1) is distinct from 'number' or (entry->>1) not in ('0','1')
     or jsonb_typeof(entry->2) is distinct from 'string' or (entry->>2) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or entry->>0=any(ids) then return jsonb_build_object('status','invalid'); end if;
  ids:=array_append(ids,entry->>0);
  mode:=(entry->>1)::integer;
  mode_slug:=case when mode=0 then 'faitofuraito_normal' else 'faitofuraito_easy' end;
  src:=src||jsonb_build_array(jsonb_build_object('start_id',entry->>0,'game_slug',mode_slug,'client_version',p_version,
    'display_name',null,'play_day',entry->>2));
 end loop;
 answer:=public.faitofuraito_start_batch_v1(src);
 if answer->>'status' is distinct from 'processed' then
  return jsonb_build_object('status',answer->>'status','retry_after_seconds',answer->'retry_after_seconds');
 end if;
 for i in 0..n-1 loop
  entry:=p_rows->i;
  item:=answer->'items'->((i+1)::text);
  if item->>'status'='accepted' and item->>'accepted'='true' and item->>'start_id'=entry->>0
    and (item->>'game_slug')=(case when (entry->>1)='0' then 'faitofuraito_normal' else 'faitofuraito_easy' end)
    and jsonb_typeof(item->'duplicate')='boolean' and jsonb_typeof(item->'play_id')='string' then
   result:=jsonb_build_array(0,entry->0,entry->1,item->'play_id',item->'duplicate');
  elsif item->>'status'='rejected' and item->>'reason' in ('invalid_receipt','start_id_conflict','invalid_input','required_input_missing') then
   result:=jsonb_build_array(2,entry->0,entry->1,item->'reason');
  else
   result:=jsonb_build_array(1,entry->0,entry->1,coalesce(item->'retry_after_seconds','60'::jsonb));
  end if;
  compact:=compact||jsonb_build_array(result);
 end loop;
 return jsonb_build_object('status','processed','rows',compact);
end;
$fn$;
revoke all on function public.faitofuraito_guest_compact_candidate_v1(text,jsonb) from public,anon,authenticated,service_role;
commit;
