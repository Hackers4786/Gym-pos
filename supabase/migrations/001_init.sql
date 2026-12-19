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

