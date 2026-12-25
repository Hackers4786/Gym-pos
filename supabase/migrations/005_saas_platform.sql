-- SaaS platform foundation. Run after migrations 001-004.
-- Existing gyms stay active without an end date during migration; new signups
-- start pending until a subscription payment is verified by the platform admin.

create table public.user_profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 email text not null,
 phone text,
 role text not null default 'gym_owner' check (role in ('super_admin','gym_owner')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create unique index user_profiles_email_unique on public.user_profiles(lower(email));

create table public.subscription_plans (
 slug text primary key check (slug in ('starter','growth','business')),
 name text not null,
 monthly_price_pkr numeric(12,2) check (monthly_price_pkr is null or monthly_price_pkr >= 0),
 max_members integer not null check (max_members > 0),
 max_branches integer not null check (max_branches > 0),
 cloud_storage_bytes bigint not null check (cloud_storage_bytes > 0),
 attendance_enabled boolean not null default false,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

insert into public.subscription_plans
 (slug,name,monthly_price_pkr,max_members,max_branches,cloud_storage_bytes,attendance_enabled)
values
 ('starter','Starter',null,100,1,1073741824,false),
 ('growth','Growth',null,500,1,5368709120,true),
 ('business','Business',null,2000,5,21474836480,true)
on conflict (slug) do update set
 name=excluded.name,
 max_members=excluded.max_members,
 max_branches=excluded.max_branches,
 cloud_storage_bytes=excluded.cloud_storage_bytes,
 attendance_enabled=excluded.attendance_enabled;

create table public.gym_subscriptions (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null unique references public.gyms(id) on delete cascade,
 plan_slug text not null references public.subscription_plans(slug),
 status text not null default 'pending_payment'
  check (status in ('pending_payment','active','suspended','cancelled')),
 current_period_start date,
 current_period_end date,
 grace_ends_on date,
 payment_reference text,
 payment_amount_pkr numeric(12,2) check (payment_amount_pkr is null or payment_amount_pkr >= 0),
 verified_at timestamptz,
 verified_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (current_period_end is null or current_period_start is null or current_period_end >= current_period_start),
 check (grace_ends_on is null or current_period_end is null or grace_ends_on >= current_period_end)
);

create table public.gym_usage (
 gym_id uuid primary key references public.gyms(id) on delete cascade,
 cloud_storage_bytes bigint not null default 0 check (cloud_storage_bytes >= 0),
 storage_measured_at timestamptz,
 updated_at timestamptz not null default now()
);

-- Backfill roles and subscriptions without interrupting current workspaces.
insert into public.user_profiles(id,email,role)
select g.owner_id,u.email,'gym_owner'
from public.gyms g join auth.users u on u.id=g.owner_id
on conflict (id) do nothing;

insert into public.gym_subscriptions(gym_id,plan_slug,status)
select g.id,'starter','active' from public.gyms g
on conflict (gym_id) do nothing;

insert into public.gym_usage(gym_id)
select g.id from public.gyms g
on conflict (gym_id) do nothing;

create or replace function public.touch_updated()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at=now(); return new; end $$;

create trigger touch_user_profiles before update on public.user_profiles
for each row execute function public.touch_updated();
create trigger touch_subscription_plans before update on public.subscription_plans
for each row execute function public.touch_updated();
create trigger touch_gym_subscriptions before update on public.gym_subscriptions
for each row execute function public.touch_updated();
create trigger touch_gym_usage before update on public.gym_usage
for each row execute function public.touch_updated();

create function public.is_platform_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.user_profiles p where p.id=auth.uid() and p.role='super_admin')
$$;
revoke all on function public.is_platform_super_admin() from public,anon;
grant execute on function public.is_platform_super_admin() to authenticated;

create function public.gym_subscription_enabled(g uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.gym_subscriptions s where s.gym_id=g and s.status='active'
  and (s.grace_ends_on is null or s.grace_ends_on >= (now() at time zone 'Asia/Karachi')::date))
$$;
revoke all on function public.gym_subscription_enabled(uuid) from public,anon;
grant execute on function public.gym_subscription_enabled(uuid) to authenticated,service_role;

create function public.gym_has_attendance(g uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select public.gym_subscription_enabled(g) and exists(
  select 1 from public.gym_subscriptions s join public.subscription_plans p on p.slug=s.plan_slug
  where s.gym_id=g and p.active and p.attendance_enabled)
$$;
revoke all on function public.gym_has_attendance(uuid) from public,anon;
grant execute on function public.gym_has_attendance(uuid) to authenticated,service_role;

create or replace function public.owns_gym(g uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(
  select 1 from public.gyms x
  join public.user_profiles p on p.id=x.owner_id and p.role='gym_owner'
  where x.id=g and x.owner_id=auth.uid() and public.gym_subscription_enabled(x.id)
 )
$$;
revoke all on function public.owns_gym(uuid) from public,anon;
grant execute on function public.owns_gym(uuid) to authenticated;

create function public.can_view_gym_billing(g uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select public.is_platform_super_admin() or exists(
  select 1 from public.gyms x join public.user_profiles p on p.id=x.owner_id
  where x.id=g and x.owner_id=auth.uid() and p.role='gym_owner'
 )
$$;
revoke all on function public.can_view_gym_billing(uuid) from public,anon;
grant execute on function public.can_view_gym_billing(uuid) to authenticated;

alter table public.user_profiles enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.gym_subscriptions enable row level security;
alter table public.gym_usage enable row level security;

create policy profile_read_self on public.user_profiles for select to authenticated
 using (id=auth.uid() or public.is_platform_super_admin());
create policy plans_read_active on public.subscription_plans for select to authenticated
 using (active or public.is_platform_super_admin());
create policy plans_admin_write on public.subscription_plans for all to authenticated
 using (public.is_platform_super_admin()) with check (public.is_platform_super_admin());
create policy subscription_read_owner_or_admin on public.gym_subscriptions for select to authenticated
 using (public.can_view_gym_billing(gym_id));
create policy subscription_admin_write on public.gym_subscriptions for all to authenticated
 using (public.is_platform_super_admin()) with check (public.is_platform_super_admin());
create policy usage_read_owner_or_admin on public.gym_usage for select to authenticated
 using (public.can_view_gym_billing(gym_id));
create policy usage_admin_write on public.gym_usage for all to authenticated
 using (public.is_platform_super_admin()) with check (public.is_platform_super_admin());

revoke all on public.user_profiles,public.subscription_plans,public.gym_subscriptions,public.gym_usage from anon,authenticated;
grant select on public.user_profiles,public.subscription_plans,public.gym_subscriptions,public.gym_usage to authenticated;
grant insert,update,delete on public.subscription_plans,public.gym_subscriptions,public.gym_usage to authenticated;

-- Every Supabase signup gets the owner role. Gym details are read from validated
-- auth metadata and inserted atomically so an email-confirmation session is safe.
create function public.handle_saas_signup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare gym_name text; owner_phone text; plan_choice text; new_gym uuid;
begin
 insert into public.user_profiles as existing_profile(id,email,phone,role)
 values(new.id,coalesce(new.email,''),nullif(trim(new.raw_user_meta_data->>'owner_phone'),''),'gym_owner')
 on conflict (id) do update set email=excluded.email, phone=coalesce(excluded.phone,existing_profile.phone);

 gym_name=trim(coalesce(new.raw_user_meta_data->>'gym_name',''));
 owner_phone=trim(coalesce(new.raw_user_meta_data->>'owner_phone',''));
 plan_choice=coalesce(new.raw_user_meta_data->>'plan_slug','starter');
 if gym_name<>'' then
  if length(gym_name)>120 or length(owner_phone)<8 or length(owner_phone)>32 then
   raise exception 'Gym name or owner phone is invalid';
  end if;
  if plan_choice not in ('starter','growth','business') then raise exception 'Unknown subscription plan'; end if;
  insert into public.gyms(owner_id,name) values(new.id,gym_name) returning id into new_gym;
  insert into public.gym_settings(gym_id) values(new_gym);
  insert into public.gym_subscriptions(gym_id,plan_slug,status) values(new_gym,plan_choice,'pending_payment');
  insert into public.gym_usage(gym_id) values(new_gym);
 end if;
 return new;
end $$;
revoke all on function public.handle_saas_signup() from public,anon,authenticated;
create trigger on_auth_user_created_saas after insert on auth.users
for each row execute function public.handle_saas_signup();

-- Super admin can add a gym for an already registered owner account.
create function public.admin_create_gym(owner_email text,gym_name text,owner_phone text,plan_choice text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare owner_user uuid; new_gym uuid;
begin
 if not public.is_platform_super_admin() then raise exception 'Access denied'; end if;
 if length(trim(gym_name)) not between 1 and 120 or length(trim(owner_phone)) not between 8 and 32 then
  raise exception 'Gym name or owner phone is invalid';
 end if;
 if plan_choice not in ('starter','growth','business') then raise exception 'Unknown subscription plan'; end if;
 select id into owner_user from public.user_profiles where lower(email)=lower(trim(owner_email)) and role='gym_owner';
 if owner_user is null then raise exception 'Create the owner account first, then add the gym'; end if;
 if exists(select 1 from public.gyms where owner_id=owner_user) then raise exception 'This owner already has a gym'; end if;
 update public.user_profiles set phone=trim(owner_phone) where id=owner_user;
 insert into public.gyms(owner_id,name) values(owner_user,trim(gym_name)) returning id into new_gym;
 insert into public.gym_settings(gym_id) values(new_gym);
 insert into public.gym_subscriptions(gym_id,plan_slug,status) values(new_gym,plan_choice,'pending_payment');
 insert into public.gym_usage(gym_id) values(new_gym);
 return new_gym;
end $$;

create function public.admin_set_subscription(
 gym uuid, plan_choice text, next_status text, period_start date, period_end date,
 amount_pkr numeric default null, reference text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
 if not public.is_platform_super_admin() then raise exception 'Access denied'; end if;
 if plan_choice not in ('starter','growth','business') then raise exception 'Unknown subscription plan'; end if;
 if next_status not in ('pending_payment','active','suspended','cancelled') then raise exception 'Unknown subscription status'; end if;
 if next_status='active' and (period_start is null or period_end is null or period_end<period_start) then
  raise exception 'An active subscription needs a valid billing period';
 end if;
 update public.gym_subscriptions set plan_slug=plan_choice,status=next_status,
  current_period_start=period_start,current_period_end=period_end,
  grace_ends_on=case when next_status='active' then period_end+4 else null end,
  payment_amount_pkr=amount_pkr,payment_reference=nullif(trim(reference),''),
  verified_at=case when next_status='active' then now() else null end,
  verified_by=case when next_status='active' then auth.uid() else null end
 where gym_id=gym returning id into result;
 if result is null then raise exception 'Gym subscription not found'; end if;
 return result;
end $$;

revoke all on function public.admin_create_gym(text,text,text,text),
 public.admin_set_subscription(uuid,text,text,date,date,numeric,text) from public,anon;
grant execute on function public.admin_create_gym(text,text,text,text),
 public.admin_set_subscription(uuid,text,text,date,date,numeric,text) to authenticated;

-- Owner access to workspace tables is valid through the 4-day grace period.
-- Billing rows remain readable so expired owners can see how to renew.
drop policy gym_update on public.gyms;
create policy gym_update on public.gyms for update to authenticated
 using (owner_id=auth.uid() and public.owns_gym(id)) with check(owner_id=auth.uid() and public.owns_gym(id));

-- The platform admin dashboard only exposes gym account/subscription metadata.
create policy gyms_admin_read on public.gyms for select to authenticated
 using (public.is_platform_super_admin());

-- Attendance is available from Growth upward, including the local fingerprint API.
drop policy owner_read on public.attendance;
create policy attendance_read_entitled on public.attendance for select to authenticated
 using (public.owns_gym(gym_id) and public.gym_has_attendance(gym_id));
drop policy owner_write on public.attendance;
create policy attendance_write_entitled on public.attendance for all to authenticated
 using (public.owns_gym(gym_id) and public.gym_has_attendance(gym_id))
 with check (public.owns_gym(gym_id) and public.gym_has_attendance(gym_id));

create function public.enforce_member_plan_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare member_limit integer; current_count integer;
begin
 select p.max_members into member_limit from public.gym_subscriptions s
 join public.subscription_plans p on p.slug=s.plan_slug and p.active
 where s.gym_id=new.gym_id and s.status='active'
  and (s.grace_ends_on is null or s.grace_ends_on >= (now() at time zone 'Asia/Karachi')::date);
 if member_limit is null then raise exception 'Active gym subscription required'; end if;
 select count(*) into current_count from public.members where gym_id=new.gym_id and archived_at is null;
 if current_count>=member_limit then raise exception 'Plan member limit reached'; end if;
 return new;
end $$;
create trigger member_plan_limit before insert on public.members
for each row execute function public.enforce_member_plan_limit();
revoke all on function public.enforce_member_plan_limit() from public,anon,authenticated;

create or replace function public.fingerprint_checkin(g uuid, code bigint, event_id_in uuid) returns text
language plpgsql security definer set search_path='' as $$
declare member_id_in uuid; prior text; result text;
begin
 if not public.gym_has_attendance(g) then raise exception 'Attendance is not included in this gym plan'; end if;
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

comment on column public.subscription_plans.cloud_storage_bytes is
 'Per-gym cloud backup and uploaded-file quota. Metering must be connected to the cloud backup/storage service before billing on usage.';
comment on column public.gym_subscriptions.grace_ends_on is
 'Access is disabled automatically after this local-date boundary when the subscription remains unpaid.';
