-- Local disabled-by-default candidate. Never activate catalog rows.
begin;
set local lock_timeout='100ms';
set local statement_timeout='5s';
-- Ensure the overlap check and trigger installation cannot race existing writes.
lock table private.faitofuraito_guest_plays_v1, private.game_play_sessions in share row exclusive mode nowait;
do $$ begin
  if (select pg_catalog.md5(prosrc) from pg_catalog.pg_proc
      where oid='public.start_game_play_v1(uuid,text,text,text)'::regprocedure) is distinct from 'da30b91849f0046eeba6c46aef745212'
     or (select pg_catalog.md5(prosrc) from pg_catalog.pg_proc
      where oid='public.start_faitofuraito_guest_play_v1(uuid,text,text)'::regprocedure) is distinct from '0cf8acd51e6d70aa0fc0cc6aead4bb8d' then
    raise exception 'Fight Flight start writers drifted; do not install this candidate without reviewing them';
  end if;
  if exists (select 1 from private.faitofuraito_guest_plays_v1 g
    join private.game_play_sessions s on s.start_id=g.start_id) then
    raise exception 'Existing Fight Flight start owners overlap; reconcile independently, never rewrite or delete silently';
  end if;
end $$;

create table private.faitofuraito_batch_control_v1 (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  first_jst_date date
);
insert into private.faitofuraito_batch_control_v1(singleton) values(true);
create table private.faitofuraito_batch_start_days_v1 (
  start_id uuid primary key,
  game_slug text not null check (game_slug in ('faitofuraito_normal','faitofuraito_easy')),
  play_id uuid not null unique,
  play_day date not null,
  named boolean not null
);
alter table private.faitofuraito_batch_control_v1 enable row level security;
alter table private.faitofuraito_batch_start_days_v1 enable row level security;
revoke all on table private.faitofuraito_batch_control_v1, private.faitofuraito_batch_start_days_v1 from public,anon,authenticated,service_role;

-- The hosted common RPC and dedicated guest RPC already acquire the exact
-- same per-UUID advisory lock. The missing direction is named-after-guest.
-- In the shared sessions table this trigger only fires for Fight Flight.
create function private.guard_faitofuraito_named_start_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(new.start_id::text,0::bigint)) then
    raise exception 'Fight Flight start temporarily busy' using errcode='PT429';
  end if;
  if exists (select 1 from private.faitofuraito_guest_plays_v1 where start_id=new.start_id) then
    raise exception 'Fight Flight start already has a guest owner' using errcode='PT409';
  end if;
  return new;
end;
$fn$;
revoke all on function private.guard_faitofuraito_named_start_v1() from public,anon,authenticated,service_role;
create trigger guard_faitofuraito_named_start_v1 before insert on private.game_play_sessions
for each row when (new.game_slug in ('faitofuraito_normal','faitofuraito_easy') and new.start_id is not null)
execute function private.guard_faitofuraito_named_start_v1();

create function public.faitofuraito_start_batch_v1(p_receipts jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='100ms' as $fn$
declare
  cfg private.faitofuraito_batch_control_v1;
  item record;
  item_status jsonb := '{}'::jsonb;
  result jsonb;
  v_id uuid;
  v_slug text;
  v_version text;
  v_name text;
  v_day date;
  v_jst_today date := (pg_catalog.statement_timestamp() at time zone 'Asia/Tokyo')::date;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
begin
  if pg_catalog.jsonb_typeof(p_receipts) is distinct from 'array' or pg_catalog.octet_length(p_receipts::text)>8000 then
    return pg_catalog.jsonb_build_object('status','invalid');
  end if;
  if pg_catalog.jsonb_array_length(p_receipts) not between 1 and 12 then
    return pg_catalog.jsonb_build_object('status','invalid');
  end if;
  select * into strict cfg from private.faitofuraito_batch_control_v1 where singleton;
  if not cfg.enabled or cfg.first_jst_date is null then
    return pg_catalog.jsonb_build_object('status','disabled','retry_after_seconds',300);
  end if;
  if not pg_catalog.pg_try_advisory_xact_lock(199058202,((coalesce(pg_catalog.hashtext(p_receipts->0->>'start_id'),0)::bigint+2147483648) % 8)::int) then
    return pg_catalog.jsonb_build_object('status','retry','retry_after_seconds',2);
  end if;

  for item in select val, n from pg_catalog.jsonb_array_elements(p_receipts) with ordinality as j(val,n)
      order by (val->>'start_id') collate "C",n
  loop
    begin
      v_slug:=item.val->>'game_slug';
      v_version:=item.val->>'client_version';
      v_name:=item.val->>'display_name';
      if pg_catalog.jsonb_typeof(item.val) is distinct from 'object'
         or item.val - array['start_id','game_slug','client_version','display_name','play_day'] <> '{}'::jsonb
         or coalesce(item.val->>'start_id','') !~ v_uuid
         or coalesce(v_slug,'') not in ('faitofuraito_normal','faitofuraito_easy')
         or pg_catalog.jsonb_typeof(item.val->'client_version') is distinct from 'string'
         or not coalesce(pg_catalog.char_length(v_version) between 1 and 80,false)
         or v_version <> pg_catalog.btrim(v_version)
         or coalesce(pg_catalog.jsonb_typeof(item.val->'display_name'),'missing') not in ('null','string')
         or (v_name is not null and (v_name <> pg_catalog.btrim(v_name) or
             not(pg_catalog.char_length(v_name) between 1 and 20)))
         or coalesce(item.val->>'play_day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'invalid receipt' using errcode='PT400';
      end if;
      v_id:=(item.val->>'start_id')::uuid;
      v_day:=(item.val->>'play_day')::date;
      if v_day > v_jst_today or v_day < cfg.first_jst_date
          or not exists (select 1 from public.games where game_slug=v_slug and is_active and submission_mode='shared')
          or not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text,0::bigint)) then
        result:=pg_catalog.jsonb_build_object('status','held','retry_after_seconds',300);
      else
        if v_name is null then
          result:=public.start_faitofuraito_guest_play_v1(v_id,v_slug,v_version);
        else
          result:=public.start_game_play_v1(v_id,v_name,v_slug,v_version);
        end if;
        if result->>'accepted'='true' then
          -- No overlay date for an existing legacy receipt; never re-date it.
          if result->>'duplicate'='false' then
            insert into private.faitofuraito_batch_start_days_v1(start_id,game_slug,play_id,play_day,named)
            values (v_id,v_slug,(result->>'play_id')::uuid,v_day,v_name is not null);
          end if;
          result:=result || pg_catalog.jsonb_build_object('status','accepted');
        elsif result->>'reason' in ('play_rate_limited','game_not_available') then
          result:=result || pg_catalog.jsonb_build_object('status','held','retry_after_seconds',300);
        elsif result->>'reason' in ('start_id_conflict','invalid_input','required_input_missing') then
          result:=result || pg_catalog.jsonb_build_object('status','rejected');
        else
          result:=pg_catalog.jsonb_build_object('status','retry','retry_after_seconds',60);
        end if;
      end if;
    exception
      when sqlstate 'PT400' or invalid_datetime_format or datetime_field_overflow then result:=pg_catalog.jsonb_build_object('status','rejected','reason','invalid_receipt');
      when sqlstate 'PT409' then result:=pg_catalog.jsonb_build_object('status','rejected','reason','start_id_conflict');
      when sqlstate 'PT429' or lock_not_available or serialization_failure or deadlock_detected then result:=pg_catalog.jsonb_build_object('status','retry','retry_after_seconds',2);
    end;
    item_status:=item_status || pg_catalog.jsonb_build_object(item.n::text,result);
  end loop;
  return pg_catalog.jsonb_build_object('status','processed','items',item_status);
end;
$fn$;
revoke all on function public.faitofuraito_start_batch_v1(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.faitofuraito_start_batch_v1(jsonb) to anon;
notify pgrst, 'reload schema';
commit;
