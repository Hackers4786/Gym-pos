-- Optional scanner integration. Run after 003 when using Supabase.
create table public.fingerprint_events (
 gym_id uuid not null references public.gyms(id), event_id uuid not null,
 status text not null check(status in ('checked_in','already_checked_in')),
 created_at timestamptz not null default now(), primary key(gym_id,event_id)
);
alter table public.fingerprint_events enable row level security;
revoke all on public.fingerprint_events from public,anon,authenticated;

create function public.fingerprint_checkin(g uuid, code bigint, event_id_in uuid) returns text
language plpgsql security definer set search_path='' as $$
declare member_id_in uuid; prior text; result text;
begin
 select m.id into member_id_in from public.members m
  where m.gym_id=g and m.member_code=code and m.archived_at is null for update;
 if member_id_in is null then return 'member_not_found'; end if;
 select e.status into prior from public.fingerprint_events e where e.gym_id=g and e.event_id=event_id_in;
 if prior is not null then return prior; end if;
 if exists(select 1 from public.attendance a where a.gym_id=g and a.member_id=member_id_in and a.checked_out is null) then
  result:='already_checked_in';
 else
  insert into public.attendance(gym_id,member_id) values(g,member_id_in);
  result:='checked_in';
 end if;
 insert into public.fingerprint_events(gym_id,event_id,status) values(g,event_id_in,result);
 return result;
end $$;
revoke all on function public.fingerprint_checkin(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.fingerprint_checkin(uuid,bigint,uuid) to service_role;
