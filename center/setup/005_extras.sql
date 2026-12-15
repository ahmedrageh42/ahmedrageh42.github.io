-- =====================================================================
-- 005 — car-size pricing, signatures, belongings (in inspection json),
--        voice notes, AI questions over the center's own data
-- =====================================================================
alter table public.cars add column size text not null default 'sedan' check (size in ('sedan','suv','van'));
alter table public.services
  add column price_suv numeric(12,2),
  add column price_van numeric(12,2);
alter table public.job_orders
  add column sign_in_path  text,
  add column sign_out_path text;

-- jobs_v / items_v were created with j.* / i.* before later columns (inspection, rating, pickup address,
-- carpet sizes...) existed, so they never exposed them. Rebuild both so every column is visible.
drop view if exists public.jobs_v;
drop view if exists public.items_v;
create view public.jobs_v with (security_invoker = true) as
select j.*,
       c.name  as customer_name, c.phone as customer_phone,
       c.phase, c.building, c.floor, c.apartment,
       car.plate, car.make, car.model, car.size as car_size,
       coalesce(t.name, j.technician_name) as tech,
       coalesce(it.subtotal, 0)                          as subtotal,
       coalesce(it.subtotal, 0) - j.discount             as total,
       coalesce(it.cost, 0)                              as cost,
       coalesce(pa.paid, 0)                              as paid,
       coalesce(it.subtotal, 0) - j.discount - coalesce(pa.paid, 0) as balance
from public.job_orders j
join public.customers c on c.id = j.customer_id
left join public.cars car on car.id = j.car_id
left join public.technicians t on t.id = j.technician_id
left join lateral (select sum(qty*unit_price) subtotal, sum(qty*coalesce(unit_cost,0)) cost
                   from public.job_items where job_id = j.id) it on true
left join lateral (select sum(amount) paid from public.payments
                   where job_id = j.id and deleted_at is null) pa on true;

create view public.items_v with (security_invoker = true) as
select i.*, j.number, j.section, j.status, j.created_at as job_date, j.deleted_at as job_deleted,
       j.customer_id, j.car_id, coalesce(t.name, j.technician_name) as tech,
       c.name as customer_name, c.phase, c.building, car.plate
from public.job_items i
join public.job_orders j on j.id = i.job_id
join public.customers c on c.id = j.customer_id
left join public.cars car on car.id = j.car_id
left join public.technicians t on t.id = j.technician_id;
grant select on public.jobs_v, public.items_v to authenticated;
revoke all on public.jobs_v, public.items_v from anon;

-- voice notes on job orders
create table public.job_audio (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  job_id     uuid not null references public.job_orders(id) on delete cascade,
  path       text not null,
  seconds    integer,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.job_audio(job_id);
create index on public.job_audio(center_id);
alter table public.job_audio enable row level security;
create trigger lock_center before update on public.job_audio for each row execute function public.tg_lock_center();
create trigger audit after insert or update or delete on public.job_audio for each row execute function public.tg_audit();
create policy job_audio_sel on public.job_audio for select to authenticated
  using (center_id = (select public.my_center()) and (deleted_at is null or (select public.has_perm('trash'))));
create policy job_audio_ins on public.job_audio for insert to authenticated with check (center_id = (select public.my_center()));
create policy job_audio_upd on public.job_audio for update to authenticated
  using (center_id = (select public.my_center()) and ((select public.has_perm('photos_delete')) or created_by = (select auth.uid())))
  with check (center_id = (select public.my_center()));
create policy job_audio_del on public.job_audio for delete to authenticated
  using (center_id = (select public.my_center()) and (select public.has_perm('trash')));
grant select, insert, update, delete on public.job_audio to authenticated;
revoke all on public.job_audio from anon;

-- the photos bucket also keeps signatures (png) and voice notes
update storage.buckets set allowed_mime_types = array['image/jpeg','image/png','image/webp','audio/webm','audio/mp4','audio/mpeg','audio/ogg','audio/aac','audio/x-m4a']
where id = 'photos';

-- ---------------------------------------------------------------- AI: per-center API key (write-only) + compact data summary
create or replace function public.set_ai_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_center() is null or not public.has_perm('manager') then raise exception 'للمدير فقط'; end if;
  if coalesce(trim(p_key), '') = '' then
    delete from public.app_secrets where name = 'anthropic_key:' || public.my_center();
  else
    insert into public.app_secrets(name, value) values ('anthropic_key:' || public.my_center(), trim(p_key))
    on conflict (name) do update set value = excluded.value;
  end if;
end $$;
create or replace function public.has_ai_key() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.app_secrets where name = 'anthropic_key:' || public.my_center())
$$;

-- everything the assistant may know, summarised (never raw rows of other centers)
create or replace function public.ai_context(p_center uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with j as (select * from public.jobs_v where center_id = p_center and deleted_at is null and status not in ('cancelled','rejected'))
  select jsonb_build_object(
    'today', current_date,
    'center', (select coalesce(settings->>'appName', name) from public.centers where id = p_center),
    'sections', (select settings->'sections' from public.centers where id = p_center),
    'monthly', (select jsonb_agg(x order by x.month) from (
        select to_char(created_at, 'YYYY-MM') as month, section, count(*) jobs, round(sum(total)) revenue, round(sum(cost)) cost, round(sum(greatest(balance,0))) unpaid
        from j where created_at > now() - interval '13 months' group by 1, 2) x),
    'expenses_monthly', (select jsonb_agg(x order by x.month) from (
        select to_char(e.spent_on, 'YYYY-MM') as month, coalesce(c.name, e.kind) category, round(sum(e.amount)) amount
        from public.expenses e left join public.expense_categories c on c.id = e.category_id
        where e.center_id = p_center and e.deleted_at is null and e.spent_on > current_date - 400 group by 1, 2) x),
    'top_services_90d', (select jsonb_agg(x) from (
        select i.description service, round(sum(i.qty)) qty, round(sum(i.qty * i.unit_price)) revenue
        from public.items_v i where i.center_id = p_center and i.job_deleted is null and i.status not in ('cancelled','rejected')
          and i.job_date > now() - interval '90 days' group by 1 order by 3 desc limit 20) x),
    'technicians_90d', (select jsonb_agg(x) from (
        select tech, count(*) jobs, round(sum(total)) revenue from j where tech is not null and created_at > now() - interval '90 days' group by 1 order by 3 desc limit 20) x),
    'customers_owing', (select jsonb_agg(x) from (
        select customer_name, customer_phone, round(sum(balance)) owed, count(*) jobs from j where balance > 0.009 group by 1, 2 order by 3 desc limit 25) x),
    'top_customers_12m', (select jsonb_agg(x) from (
        select customer_name, count(*) visits, round(sum(total)) spent, max(created_at)::date last_visit from j where created_at > now() - interval '12 months'
        group by customer_id, customer_name order by 3 desc limit 25) x),
    'subscriptions', (select jsonb_build_object('active', count(*) filter (where status = 'active'), 'ending_7d', count(*) filter (where status = 'active' and ends_on <= current_date + 7),
        'unpaid', round(sum(balance) filter (where balance > 0))) from public.subs_v where center_id = p_center and deleted_at is null),
    'carpets_in_house', (select count(*) from public.job_items i join public.job_orders o on o.id = i.job_id
        where o.center_id = p_center and o.section = 'carpet' and o.deleted_at is null and o.status <> 'cancelled' and coalesce(i.item_status, 'received') <> 'delivered'),
    'low_stock', (select jsonb_agg(x) from (select name, on_hand, min_qty from public.stock_v where center_id = p_center and deleted_at is null and on_hand <= min_qty) x),
    'suppliers_owed', (select jsonb_agg(x) from (select name, balance from public.suppliers_v where center_id = p_center and deleted_at is null and balance > 0) x),
    'ratings_90d', (select jsonb_build_object('avg', round(avg(rating), 2), 'count', count(rating), 'low', count(*) filter (where rating <= 3)) from j where rated_at > now() - interval '90 days'),
    'weekday_90d', (select jsonb_agg(x) from (select to_char(created_at, 'Day') as weekday, count(*) jobs, round(sum(total)) revenue from j where created_at > now() - interval '90 days' group by 1) x)
  )
$$;
revoke execute on function public.ai_context(uuid) from public, anon, authenticated;
revoke execute on function public.set_ai_key(text), public.has_ai_key() from public, anon;
grant execute on function public.set_ai_key(text), public.has_ai_key() to authenticated;
