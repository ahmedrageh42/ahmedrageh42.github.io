-- 006: close a carpet order automatically once every piece in it has been delivered,
-- and repair orders that were left open by the old status-cycling bug.
create or replace function public.tg_carpet_autoclose() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.item_status = 'delivered' and old.item_status is distinct from 'delivered'
     and exists (select 1 from job_orders j where j.id = new.job_id and j.section = 'carpet'
                 and j.status not in ('delivered', 'cancelled', 'rejected') and j.deleted_at is null)
     and not exists (select 1 from job_items i where i.job_id = new.job_id
                     and coalesce(i.item_status, 'received') <> 'delivered') then
    perform set_config('app.bypass', 'system', true);
    update job_orders set status = 'delivered' where id = new.job_id;
    perform set_config('app.bypass', '', true);
  end if;
  return new;
end $$;
revoke execute on function public.tg_carpet_autoclose() from public, anon, authenticated;

drop trigger if exists carpet_autoclose on public.job_items;
create trigger carpet_autoclose after update of item_status on public.job_items
  for each row execute function public.tg_carpet_autoclose();

-- repair: carpet orders whose pieces are all delivered but the order is still open
select set_config('app.bypass', 'system', true);
update public.job_orders j set status = 'delivered'
 where j.section = 'carpet' and j.deleted_at is null
   and j.status not in ('delivered', 'cancelled', 'rejected')
   and exists (select 1 from public.job_items i where i.job_id = j.id)
   and not exists (select 1 from public.job_items i where i.job_id = j.id and coalesce(i.item_status, 'received') <> 'delivered');
select set_config('app.bypass', '', true);
