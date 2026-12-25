-- Fresh Supabase project setup. Run once in SQL Editor, in this order.
-- Do not rerun after the schema has been created. For an existing project, use only the missing migrations.

-- ===== supabase/migrations/001_init.sql =====
-- Run once in the Supabase SQL editor.
create extension if not exists pgcrypto;
create table public.gyms (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
 name text not null check (length(name) between 1 and 120),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.gym_settings (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null unique references public.gyms(id),
 currency text not null default 'PKR' check (currency ~ '^[A-Z]{3}$'),
 timezone text not null default 'Asia/Karachi',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.members (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 member_code bigint generated always as identity, name text not null check (length(name) between 1 and 120),
 phone text not null, whatsapp text, whatsapp_consent boolean not null default false,
 photo_url text, registered_on date not null default current_date, archived_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(gym_id,id), unique(gym_id,member_code)
);
create table public.membership_plans (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 name text not null check (length(name) between 1 and 100), duration_months integer not null check(duration_months between 0 and 120),
 duration_days integer not null default 0 check(duration_days between 0 and 3660),
 price numeric(12,2) not null check(price >= 0), description text not null default '',
 active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check ((duration_months > 0 and duration_days = 0) or (duration_months = 0 and duration_days > 0)),
 unique(gym_id,id)
);
-- Each membership represents one billing cycle. Dates are inclusive.
create table public.memberships (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 member_id uuid not null, plan_id uuid not null, start_date date not null, end_date date not null,
 fee numeric(12,2) not null check(fee >= 0), discount numeric(12,2) not null default 0 check(discount >= 0 and discount <= fee),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.members(gym_id,id),
 foreign key(gym_id,plan_id) references public.membership_plans(gym_id,id),
 check(end_date >= start_date), unique(gym_id,id), unique(gym_id,member_id,start_date)
);
create table public.payments (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 membership_id uuid not null, amount numeric(12,2) not null check(amount > 0),
 method text not null check(method in ('cash','bank','online')), paid_on date not null,
 reference text, request_id uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(gym_id,membership_id) references public.memberships(gym_id,id), unique(gym_id,request_id)
);
create unique index payments_reference_unique on public.payments(gym_id,lower(reference)) where reference is not null;
create table public.attendance (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 member_id uuid not null, checked_in timestamptz not null default now(), checked_out timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.members(gym_id,id), check(checked_out is null or checked_out >= checked_in)
);
create unique index attendance_one_open on public.attendance(gym_id,member_id) where checked_out is null;
create table public.expenses (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 category text not null check(category in ('Rent','Electricity','Salaries','Equipment','Maintenance','Cleaning','Other')),
 amount numeric(12,2) not null check(amount > 0), expense_date date not null, description text not null check(length(description) between 1 and 500),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.notification_logs (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 membership_id uuid not null, sent_at timestamptz not null default now(),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(gym_id,membership_id) references public.memberships(gym_id,id), unique(gym_id,membership_id)
);
create table public.audit_logs (
 id uuid primary key default gen_random_uuid(), gym_id uuid not null references public.gyms(id),
 actor_id uuid, entity text not null, operation text not null, record_id uuid,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index members_gym on public.members(gym_id);
create index plans_gym on public.membership_plans(gym_id);
create index memberships_member on public.memberships(gym_id,member_id,end_date);
create index payments_date on public.payments(gym_id,paid_on);
create index payments_cycle on public.payments(gym_id,membership_id);
create index attendance_date on public.attendance(gym_id,checked_in);
create index expenses_date on public.expenses(gym_id,expense_date);
create index audit_gym on public.audit_logs(gym_id,created_at);
create function public.owns_gym(g uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.gyms where id=g and owner_id=auth.uid())
$$;
revoke all on function public.owns_gym(uuid) from public;
grant execute on function public.owns_gym(uuid) to authenticated;
create function public.touch_updated() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at=now(); return new; end $$;
create function public.audit_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
 if TG_OP='DELETE' then r=old; else r=new; end if;
 insert into public.audit_logs(gym_id,actor_id,entity,operation,record_id)
 values(r.gym_id,auth.uid(),TG_TABLE_NAME,TG_OP,r.id);
 return null;
end $$;
do $$ declare t text; begin
 foreach t in array array['gyms','gym_settings','members','membership_plans','memberships','payments','attendance','expenses','notification_logs','audit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create trigger touch before update on public.%I for each row execute function public.touch_updated()',t);
 end loop;
 foreach t in array array['gym_settings','members','membership_plans','memberships','payments','attendance','expenses','notification_logs','audit_logs'] loop
  execute format('create policy owner_read on public.%I for select to authenticated using (public.owns_gym(gym_id))',t);
 end loop;
 foreach t in array array['gym_settings','members','membership_plans','attendance','expenses'] loop
  execute format('create policy owner_write on public.%I for all to authenticated using (public.owns_gym(gym_id)) with check (public.owns_gym(gym_id))',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 end loop;
 foreach t in array array['members','membership_plans','memberships','payments','attendance','expenses','notification_logs'] loop
  execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit_change()',t);
 end loop;
end $$;
create policy gym_read on public.gyms for select to authenticated using(owner_id=auth.uid());
create policy gym_update on public.gyms for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
revoke all on public.gyms,public.gym_settings,public.members,public.membership_plans,public.memberships,public.payments,public.attendance,public.expenses,public.notification_logs,public.audit_logs from anon;
revoke insert,update,delete on public.memberships,public.payments,public.notification_logs,public.audit_logs from authenticated;
grant select on public.gyms,public.gym_settings,public.members,public.membership_plans,public.memberships,public.payments,public.attendance,public.expenses,public.notification_logs,public.audit_logs to authenticated;
grant update(name) on public.gyms to authenticated;
grant usage,select on all sequences in schema public to authenticated;

create function public.assign_membership(g uuid,m uuid,p uuid,s date,d numeric default 0) returns uuid
language plpgsql security definer set search_path = '' as $$
declare plan public.membership_plans; finish date; result uuid;
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 perform 1 from public.members where gym_id=g and id=m and archived_at is null for update;
 if not found then raise exception 'Member not found'; end if;
 select * into plan from public.membership_plans where gym_id=g and id=p and active;
 if not found then raise exception 'Active plan not found'; end if;
 if s is null or d is null or d<0 or d>plan.price then raise exception 'Invalid start date or discount'; end if;
 finish=(s + make_interval(months=>plan.duration_months,days=>plan.duration_days))::date - 1;
 if exists(select 1 from public.memberships where gym_id=g and member_id=m and start_date<=finish and end_date>=s) then
  raise exception 'Membership dates overlap an existing billing cycle';
 end if;
 insert into public.memberships(gym_id,member_id,plan_id,start_date,end_date,fee,discount)
 values(g,m,p,s,finish,plan.price,d) returning id into result;
 return result;
end $$;
create function public.record_payment(g uuid,c uuid,a numeric,method_in text,day_in date,ref_in text,req uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare due numeric; paid numeric; result uuid; prior public.payments;
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 select fee-discount into due from public.memberships where gym_id=g and id=c for update;
 if not found then raise exception 'Billing cycle not found'; end if;
 select * into prior from public.payments where gym_id=g and request_id=req;
 if found then
  if prior.membership_id<>c or prior.amount<>a or prior.method<>method_in or prior.paid_on<>day_in or prior.reference is distinct from nullif(trim(ref_in),'') then raise exception 'Request ID already used'; end if;
  return prior.id;
 end if;
 select coalesce(sum(amount),0) into paid from public.payments where gym_id=g and membership_id=c;
 if a is null or a<=0 or a>due-paid or req is null then raise exception 'Amount exceeds outstanding balance or is invalid'; end if;
 insert into public.payments(gym_id,membership_id,amount,method,paid_on,reference,request_id)
 values(g,c,a,method_in,day_in,nullif(trim(ref_in),''),req) returning id into result;
 return result;
end $$;
create function public.mark_reminder(g uuid,c uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid; due numeric; consent boolean; phone text;
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 select s.fee-s.discount,m.whatsapp_consent,m.whatsapp into due,consent,phone
 from public.memberships s join public.members m on m.id=s.member_id and m.gym_id=s.gym_id
 where s.gym_id=g and s.id=c and m.archived_at is null for update of s;
 if not found or not consent or phone is null or phone !~ '^[1-9][0-9]{7,14}$' then raise exception 'Member is not eligible'; end if;
 if due <= (select coalesce(sum(amount),0) from public.payments where gym_id=g and membership_id=c) then raise exception 'Already paid'; end if;
 insert into public.notification_logs(gym_id,membership_id) values(g,c) returning id into result;
 return result;
end $$;
revoke all on function public.assign_membership(uuid,uuid,uuid,date,numeric),public.record_payment(uuid,uuid,numeric,text,date,text,uuid),public.mark_reminder(uuid,uuid) from public,anon;
grant execute on function public.assign_membership(uuid,uuid,uuid,date,numeric),public.record_payment(uuid,uuid,numeric,text,date,text,uuid),public.mark_reminder(uuid,uuid) to authenticated;



-- ===== supabase/migrations/002_undo_reminder.sql =====
-- Run after 001_init.sql to allow owners to correct an erroneous confirmation.
create function public.undo_reminder(g uuid,r uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not public.owns_gym(g) then raise exception 'Access denied'; end if;
 delete from public.notification_logs where gym_id=g and id=r;
 if not found then raise exception 'Reminder not found'; end if;
end $$;
revoke all on function public.undo_reminder(uuid,uuid) from public,anon;
grant execute on function public.undo_reminder(uuid,uuid) to authenticated;


-- ===== supabase/migrations/003_recurring_enrollment.sql =====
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


-- ===== supabase/migrations/004_fingerprint_checkin.sql =====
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


-- ===== supabase/migrations/005_saas_platform.sql =====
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
