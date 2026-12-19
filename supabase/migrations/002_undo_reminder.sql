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
