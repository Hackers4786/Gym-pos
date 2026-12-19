-- Run once after 001 and 002 on an existing Supabase project.
create table public.renewal_schedules (
 gym_id uuid not null references public.gyms(id),
 member_id uuid not null, plan_id uuid not null, anchor_date date not null,
 duration_months integer not null, duration_days integer not null,
 fee numeric(12,2) not null check(fee>=0),
 discount numeric(12,2) not null check(discount>=0 and discount<=fee),
 next_index integer not null default 1 check(next_index>=1),
 enabled boolean not null default true, paused_reason text,
 primary key(gym_id,member_id),
 foreign key(gym_id,member_id) references public.members(gym_id,id),
 foreign key(gym_id,plan_id) references public.membership_plans(gym_id,id),
 check((duration_months between 1 and 120 and duration_days=0) or
       (duration_months=0 and duration_days between 1 and 3660))
);
alter table public.renewal_schedules enable row level security;
create policy owner_read on public.renewal_schedules for select to authenticated using(public.owns_gym(gym_id));
grant select on public.renewal_schedules to authenticated;

create function public.save_enrollment(g uuid, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare m uuid; p uuid; c uuid; plan public.membership_plans; custom jsonb; member_data jsonb;
 s date; d numeric;
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 member_data=payload->'member';
 if member_data is not null and member_data<>'null'::jsonb then
  insert into public.members(gym_id,name,phone,whatsapp,whatsapp_consent,photo_url,registered_on)
  values(g,member_data->>'name',member_data->>'phone',nullif(member_data->>'whatsapp',''),
   coalesce((member_data->>'whatsapp_consent')::boolean,false),nullif(member_data->>'photo_url',''),
   (member_data->>'registered_on')::date) returning id into m;
 else m=(payload->>'member_id')::uuid;
 end if;
 custom=payload->'custom_plan';
 if custom is not null and custom<>'null'::jsonb then
  insert into public.membership_plans(gym_id,name,duration_months,duration_days,price,description,active)
  values(g,custom->>'name',(custom->>'duration_months')::integer,(custom->>'duration_days')::integer,
   (custom->>'price')::numeric,'Custom membership',true) returning id into p;
 else p=(payload->>'plan_id')::uuid;
 end if;
 s=(payload->>'start_date')::date; d=(payload->>'discount')::numeric;
 c=public.assign_membership(g,m,p,s,d);
 select * into strict plan from public.membership_plans where gym_id=g and id=p;
 if coalesce((payload->>'repeat')::boolean,false) then
  insert into public.renewal_schedules(gym_id,member_id,plan_id,anchor_date,duration_months,duration_days,fee,discount,next_index,enabled)
  values(g,m,p,s,plan.duration_months,plan.duration_days,plan.price,d,1,true)
  on conflict(gym_id,member_id) do update set plan_id=excluded.plan_id,anchor_date=excluded.anchor_date,
   duration_months=excluded.duration_months,duration_days=excluded.duration_days,fee=excluded.fee,
   discount=excluded.discount,next_index=1,enabled=true,paused_reason=null;
 else
  update public.renewal_schedules set enabled=false,paused_reason=null where gym_id=g and member_id=m;
 end if;
 return c;
end $$;

create function public.sync_renewals(g uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.renewal_schedules; today date; s date; e date; n integer; existing date; i integer;
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 select (now() at time zone gs.timezone)::date into strict today from public.gym_settings gs where gs.gym_id=g;
 for r in select * from public.renewal_schedules where gym_id=g and enabled for update loop
  if not exists(select 1 from public.members where gym_id=g and id=r.member_id and archived_at is null) then continue; end if;
  n=r.next_index;
  for i in 1..120 loop
   s=(r.anchor_date+make_interval(months=>r.duration_months*n,days=>r.duration_days*n))::date;
   if s>today+3 then exit; end if;
   e=(r.anchor_date+make_interval(months=>r.duration_months*(n+1),days=>r.duration_days*(n+1)))::date-1;
   select start_date into existing from public.memberships
    where gym_id=g and member_id=r.member_id and start_date<=e and end_date>=s limit 1;
   if found and existing<>s then
    update public.renewal_schedules set enabled=false,paused_reason='Overlapping membership dates. Assign a new schedule.'
     where gym_id=g and member_id=r.member_id;
    exit;
   end if;
   if not found then
    insert into public.memberships(gym_id,member_id,plan_id,start_date,end_date,fee,discount)
    values(g,r.member_id,r.plan_id,s,e,r.fee,r.discount);
   end if;
   n=n+1;
   update public.renewal_schedules set next_index=n where gym_id=g and member_id=r.member_id;
  end loop;
 end loop;
end $$;
create function public.stop_renewal(g uuid,m uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 update public.renewal_schedules set enabled=false,paused_reason=null where gym_id=g and member_id=m;
 if not found then raise exception 'Renewal schedule not found'; end if;
end $$;
revoke all on function public.save_enrollment(uuid,jsonb),public.sync_renewals(uuid),public.stop_renewal(uuid,uuid) from public,anon;
grant execute on function public.save_enrollment(uuid,jsonb),public.sync_renewals(uuid),public.stop_renewal(uuid,uuid) to authenticated;
