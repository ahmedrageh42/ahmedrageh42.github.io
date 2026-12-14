-- =====================================================================
-- 002 — Car wash (Carzila) features
-- subscriptions & daily schedule, prepaid wallet, loyalty, company accounts,
-- offers, public bookings, pre-wash inspection, shift closing, consumables
-- stock with service recipes, commissions, carpet washing section.
-- =====================================================================

-- ---------------------------------------------------------------- sections: add carpet
alter table public.services    drop constraint services_section_check;
alter table public.services    add  constraint services_section_check check (section in ('maint','wash','carpet'));
alter table public.technicians drop constraint technicians_section_check;
alter table public.technicians add  constraint technicians_section_check check (section in ('maint','wash','carpet'));
alter table public.job_orders  drop constraint job_orders_section_check;
alter table public.job_orders  add  constraint job_orders_section_check check (section in ('maint','wash','carpet'));
alter table public.job_photos  drop constraint job_photos_stage_check;
alter table public.job_photos  add  constraint job_photos_stage_check check (stage in ('before','after','inspection','other'));

-- ---------------------------------------------------------------- new columns
alter table public.customers
  add column account_type   text not null default 'individual' check (account_type in ('individual','company')),
  add column contact_person text,
  add column last_contacted_at timestamptz;

alter table public.technicians
  add column commission_type  text not null default 'none' check (commission_type in ('none','percent','fixed')),
  add column commission_value numeric(12,2) not null default 0,
  add column visit_rate       numeric(12,2) not null default 0;

alter table public.job_orders
  add column inspection     jsonb,
  add column offer_id       uuid,
  add column booking_id     uuid,
  add column loyalty_free   boolean not null default false,
  add column pickup_address text;

alter table public.payments
  add column kind text not null default 'job' check (kind in ('job','topup','subscription')),
  add column subscription_id uuid;

-- ---------------------------------------------------------------- stock (consumables & parts)
create table public.stock_items (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name       text not null,
  unit       text not null default 'قطعة',
  kind       text not null default 'consumable' check (kind in ('consumable','part')),
  min_qty    numeric(12,3) not null default 0,
  unit_cost  numeric(12,2) not null default 0,
  sale_price numeric(12,2),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.stock_items(center_id);

alter table public.job_items
  add column stock_item_id uuid references public.stock_items(id),
  add column width   numeric(8,2),
  add column length  numeric(8,2),
  add column item_status text check (item_status in ('received','washing','drying','ready','delivered'));
create index on public.job_items(stock_item_id);

create table public.stock_moves (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  item_id     uuid not null references public.stock_items(id) on delete cascade,
  qty         numeric(12,3) not null check (qty <> 0),
  kind        text not null check (kind in ('purchase','use','sale','adjust','return')),
  unit_cost   numeric(12,2),
  job_id      uuid references public.job_orders(id) on delete cascade,
  job_item_id uuid references public.job_items(id) on delete cascade,
  notes       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.stock_moves(item_id);
create index on public.stock_moves(job_id);
create index on public.stock_moves(job_item_id);
create index on public.stock_moves(center_id, created_at desc);

create table public.service_recipes (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  item_id    uuid not null references public.stock_items(id) on delete cascade,
  qty        numeric(12,3) not null check (qty > 0),
  unique (service_id, item_id)
);
create index on public.service_recipes(item_id);

create view public.stock_v with (security_invoker = true) as
select s.*, coalesce(m.on_hand, 0) as on_hand, coalesce(m.on_hand, 0) * s.unit_cost as stock_value
from public.stock_items s
left join lateral (select sum(qty) on_hand from public.stock_moves where item_id = s.id) m on true;

-- cost of an item line: recipe cost for a service, item cost for a part
create or replace function public.tg_item_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.unit_cost is null then
    if new.stock_item_id is not null then
      select unit_cost into new.unit_cost from public.stock_items where id = new.stock_item_id;
    elsif new.service_id is not null then
      select nullif(sum(r.qty * s.unit_cost), 0) into new.unit_cost
      from public.service_recipes r join public.stock_items s on s.id = r.item_id
      where r.service_id = new.service_id;
    end if;
  end if;
  return new;
end $$;
create trigger item_cost before insert on public.job_items for each row execute function public.tg_item_cost();

-- rebuild a job's stock movements from its lines (nothing when cancelled / deleted)
create or replace function public.sync_job_stock(p_job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare j record;
begin
  delete from public.stock_moves where job_id = p_job;
  select * into j from public.job_orders where id = p_job;
  if j.id is null or j.status = 'cancelled' or j.deleted_at is not null then return; end if;
  insert into public.stock_moves(center_id, item_id, qty, kind, unit_cost, job_id, job_item_id, created_by)
  select i.center_id, i.stock_item_id, -i.qty, 'sale', i.unit_cost, i.job_id, i.id, i.created_by
  from public.job_items i where i.job_id = p_job and i.stock_item_id is not null and i.qty <> 0;
  insert into public.stock_moves(center_id, item_id, qty, kind, unit_cost, job_id, job_item_id, created_by)
  select i.center_id, r.item_id, -(r.qty * i.qty), 'use', s.unit_cost, i.job_id, i.id, i.created_by
  from public.job_items i
  join public.service_recipes r on r.service_id = i.service_id
  join public.stock_items s on s.id = r.item_id
  where i.job_id = p_job and i.service_id is not null and i.stock_item_id is null and i.qty <> 0;
end $$;
revoke execute on function public.sync_job_stock(uuid) from public, anon, authenticated;

create or replace function public.tg_items_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_job_stock(coalesce(new.job_id, old.job_id));
  return null;
end $$;
create trigger items_stock after insert or update or delete on public.job_items
  for each row execute function public.tg_items_stock();

create or replace function public.tg_job_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.status = 'cancelled') is distinct from (old.status = 'cancelled')
     or (new.deleted_at is null) is distinct from (old.deleted_at is null) then
    perform public.sync_job_stock(new.id);
  end if;
  return null;
end $$;
create trigger job_stock after update on public.job_orders for each row execute function public.tg_job_stock();

-- ---------------------------------------------------------------- wallet (prepaid balance)
create table public.wallet_tx (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  amount      numeric(12,2) not null check (amount <> 0),
  kind        text not null check (kind in ('topup','bonus','use','refund','adjust')),
  job_id      uuid references public.job_orders(id) on delete set null,
  payment_id  uuid references public.payments(id) on delete cascade,
  notes       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid
);
create index on public.wallet_tx(customer_id);
create index on public.wallet_tx(payment_id);
create index on public.wallet_tx(center_id, created_at desc);

create view public.wallets_v with (security_invoker = true) as
select customer_id, sum(amount) as balance, max(created_at) as last_at
from public.wallet_tx where deleted_at is null group by customer_id;

-- paying a job "from balance" spends the wallet; deleting that payment refunds it
create or replace function public.tg_wallet_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare bal numeric;
begin
  if tg_op = 'INSERT' and new.method = 'wallet' then
    if new.customer_id is null then raise exception 'حدد العميل للدفع من الرصيد'; end if;
    select coalesce(sum(amount), 0) into bal from public.wallet_tx
      where customer_id = new.customer_id and deleted_at is null;
    if bal < new.amount then
      raise exception 'رصيد العميل غير كافٍ (المتاح %)', bal;
    end if;
    insert into public.wallet_tx(center_id, customer_id, amount, kind, job_id, payment_id, created_by)
    values (new.center_id, new.customer_id, -new.amount, 'use', new.job_id, new.id, new.created_by);
  elsif tg_op = 'UPDATE' and new.method = 'wallet' and (new.deleted_at is null) is distinct from (old.deleted_at is null) then
    update public.wallet_tx set deleted_at = new.deleted_at, deleted_by = new.deleted_by where payment_id = new.id;
  end if;
  return null;
end $$;
create trigger wallet_payment after insert or update on public.payments
  for each row execute function public.tg_wallet_payment();

-- ---------------------------------------------------------------- subscriptions
create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name        text not null,
  section     text not null default 'wash' check (section in ('maint','wash','carpet')),
  price       numeric(12,2) not null default 0,
  period_days integer not null default 30 check (period_days > 0),
  washes      integer check (washes is null or washes > 0),
  days        integer[] not null default '{}',   -- 0=Sunday … 6=Saturday
  notes       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid
);

create table public.subscriptions (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null default public.my_center() references public.centers(id) on delete cascade,
  customer_id   uuid not null references public.customers(id) on delete cascade,
  car_id        uuid references public.cars(id) on delete set null,
  plan_id       uuid references public.plans(id) on delete set null,
  price         numeric(12,2) not null default 0,
  starts_on     date not null default current_date,
  ends_on       date not null,
  washes_total  integer,
  days          integer[] not null default '{}',
  technician_id uuid references public.technicians(id) on delete set null,
  status        text not null default 'active' check (status in ('active','paused','ended','cancelled')),
  qr_token      text not null unique default encode(extensions.gen_random_bytes(9), 'hex'),
  notes         text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid
);
create index on public.subscriptions(center_id, status);
create index on public.subscriptions(customer_id);
create index on public.subscriptions(car_id);
create index on public.subscriptions(plan_id);
create index on public.subscriptions(technician_id);

create table public.sub_visits (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null default public.my_center() references public.centers(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  visit_date      date not null default current_date,
  status          text not null default 'done' check (status in ('done','skipped')),
  technician_id   uuid references public.technicians(id) on delete set null,
  photo_path      text,
  notes           text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (subscription_id, visit_date)
);
create index on public.sub_visits(center_id, visit_date);
create index on public.sub_visits(technician_id);

create view public.subs_v with (security_invoker = true) as
select s.*,
       c.name as customer_name, c.phone as customer_phone, c.phase, c.building, c.floor, c.apartment, c.address_text,
       car.plate, car.make, car.model, car.color,
       p.name as plan_name, t.name as tech,
       coalesce(v.used, 0) as used,
       case when s.washes_total is null then null else s.washes_total - coalesce(v.used, 0) end as remaining,
       coalesce(pa.paid, 0) as paid,
       s.price - coalesce(pa.paid, 0) as balance,
       (s.ends_on - current_date) as days_left,
       v.last_visit
from public.subscriptions s
join public.customers c on c.id = s.customer_id
left join public.cars car on car.id = s.car_id
left join public.plans p on p.id = s.plan_id
left join public.technicians t on t.id = s.technician_id
left join lateral (select count(*) filter (where status = 'done') used, max(visit_date) last_visit
                   from public.sub_visits where subscription_id = s.id) v on true
left join lateral (select sum(amount) paid from public.payments
                   where subscription_id = s.id and deleted_at is null) pa on true;

-- ---------------------------------------------------------------- offers
create table public.offers (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name       text not null,
  kind       text not null default 'percent' check (kind in ('percent','amount')),
  value      numeric(12,2) not null check (value > 0),
  section    text check (section in ('maint','wash','carpet')),
  starts_on  date,
  ends_on    date,
  message    text,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
alter table public.job_orders add constraint job_orders_offer_fk foreign key (offer_id) references public.offers(id) on delete set null;
create index on public.job_orders(offer_id);

create view public.customer_visits_v with (security_invoker = true) as
select c.id as customer_id, c.name, c.phone, c.phase, c.building, c.account_type, c.last_contacted_at,
       count(j.id) as visits, max(j.created_at) as last_visit,
       sum(case when j.section = 'wash' then 1 else 0 end) as wash_visits
from public.customers c
left join public.job_orders j on j.customer_id = c.id and j.deleted_at is null and j.status not in ('cancelled','rejected')
where c.deleted_at is null
group by c.id;

-- ---------------------------------------------------------------- bookings (public link)
create table public.bookings (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name         text not null,
  phone        text not null,
  plate        text,
  car_desc     text,
  service_id   uuid references public.services(id) on delete set null,
  section      text check (section in ('maint','wash','carpet')),
  booking_date date not null,
  slot         text,
  address      text,
  notes        text,
  source       text not null default 'web' check (source in ('web','phone','staff')),
  status       text not null default 'new' check (status in ('new','confirmed','done','cancelled')),
  job_id       uuid references public.job_orders(id) on delete set null,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid
);
create index on public.bookings(center_id, booking_date);
create index on public.bookings(center_id, status);
create index on public.bookings(service_id);
create index on public.bookings(job_id);
alter table public.job_orders add constraint job_orders_booking_fk foreign key (booking_id) references public.bookings(id) on delete set null;
create index on public.job_orders(booking_id);

create or replace function public.booking_info(p_center uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', coalesce(c.settings->>'appName', c.name),
    'phone', c.settings->>'phone',
    'address', c.settings->>'address',
    'booking', coalesce(c.settings->'booking', '{}'::jsonb),
    'sections', coalesce(c.settings->'sections', '{}'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'section', s.section, 'price', s.price) order by s.section, s.sort, s.name)
                          from public.services s where s.center_id = c.id and s.active and s.deleted_at is null
                            and s.section = any(case when jsonb_typeof(c.settings->'booking'->'sections') = 'array' then array(select jsonb_array_elements_text(c.settings->'booking'->'sections')) else array['wash'] end)), '[]'::jsonb))
  from public.centers c
  where c.id = p_center and coalesce((c.settings->'booking'->>'enabled')::boolean, false)
$$;

create or replace function public.create_booking(
  p_center uuid, p_name text, p_phone text, p_plate text, p_car text, p_service uuid,
  p_date date, p_slot text, p_address text, p_notes text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st jsonb; sec text; bid uuid; digits text;
begin
  select settings into st from public.centers where id = p_center;
  if st is null or not coalesce((st->'booking'->>'enabled')::boolean, false) then
    raise exception 'الحجز غير متاح حالياً';
  end if;
  p_name := left(trim(coalesce(p_name, '')), 80);
  digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(p_name) < 2 then raise exception 'اكتب الاسم'; end if;
  if length(digits) < 8 or length(digits) > 15 then raise exception 'رقم التليفون غير صحيح'; end if;
  if p_date is null or p_date < current_date or p_date > current_date + 30 then raise exception 'اختر تاريخاً خلال 30 يوماً'; end if;
  if (select count(*) from public.bookings where center_id = p_center and phone = digits and created_at > now() - interval '1 day') >= 3 then
    raise exception 'تم استلام حجوزاتك بالفعل، سنتواصل معك';
  end if;
  if (select count(*) from public.bookings where center_id = p_center and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'الحجز مشغول حالياً، حاول بعد قليل';
  end if;
  if p_service is not null then
    select section into sec from public.services where id = p_service and center_id = p_center and active and deleted_at is null;
    if sec is null then p_service := null; end if;
  end if;
  insert into public.bookings(center_id, name, phone, plate, car_desc, service_id, section, booking_date, slot, address, notes, source)
  values (p_center, p_name, digits, left(nullif(trim(p_plate), ''), 30), left(nullif(trim(p_car), ''), 80), p_service,
          coalesce(sec, 'wash'), p_date, left(nullif(trim(p_slot), ''), 30), left(nullif(trim(p_address), ''), 200), left(nullif(trim(p_notes), ''), 500), 'web')
  returning id into bid;
  return jsonb_build_object('ok', true, 'id', bid);
end $$;
revoke execute on function public.booking_info(uuid) from public;
revoke execute on function public.create_booking(uuid, text, text, text, text, uuid, date, text, text, text) from public;
grant execute on function public.booking_info(uuid) to anon, authenticated;
grant execute on function public.create_booking(uuid, text, text, text, text, uuid, date, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- shifts (cash closing)
create table public.shifts (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null default public.my_center() references public.centers(id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  opened_at    timestamptz not null default now(),
  opening_cash numeric(12,2) not null default 0,
  closed_at    timestamptz,
  expected     jsonb,
  counted      jsonb,
  diff         numeric(12,2),
  notes        text
);
create index on public.shifts(center_id, opened_at desc);
create index on public.shifts(user_id);
create unique index shifts_one_open on public.shifts(user_id) where closed_at is null;

-- =====================================================================
-- generic triggers, RLS, audit for the new tables
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['stock_items','wallet_tx','plans','subscriptions','offers','bookings'] loop
    execute format('create trigger lock_center before update on public.%I for each row execute function public.tg_lock_center()', t);
    execute format('create trigger soft_delete before update on public.%I for each row execute function public.tg_soft_delete()', t);
  end loop;
  foreach t in array array['stock_moves'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['stock_items','service_recipes','wallet_tx','plans','subscriptions','sub_visits','offers','bookings','shifts'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
create trigger touch before update on public.subscriptions for each row execute function public.tg_touch();

-- tables with soft delete: view / insert / update / hard delete
do $$
declare r record;
begin
  for r in select * from (values
      ('stock_items',   null,            'stock'),
      ('wallet_tx',     'customers_view','wallet'),
      ('plans',         null,            'subscriptions'),
      ('subscriptions', null,            'subscriptions'),
      ('offers',        null,            'offers'),
      ('bookings',      'bookings',      'bookings')
    ) as v(t, view_perm, edit_perm)
  loop
    execute format($f$create policy %1$s_sel on public.%1$I for select to authenticated
      using (center_id = (select public.my_center()) and (deleted_at is null or (select public.has_perm('trash'))) %2$s)$f$, r.t,
      case when r.view_perm is null then '' else format('and (select public.has_perm(%L))', r.view_perm) end);
    execute format($f$create policy %1$s_ins on public.%1$I for insert to authenticated
      with check (center_id = (select public.my_center()) and (select public.has_perm(%2$L)))$f$, r.t, r.edit_perm);
    execute format($f$create policy %1$s_upd on public.%1$I for update to authenticated
      using (center_id = (select public.my_center())) with check (center_id = (select public.my_center()))$f$, r.t);
    execute format($f$create policy %1$s_del on public.%1$I for delete to authenticated
      using (center_id = (select public.my_center()) and (select public.has_perm('trash')))$f$, r.t);
  end loop;
end $$;

-- edit permission on update for the new soft-delete tables
create or replace function public.tg_edit_perm2() returns trigger language plpgsql set search_path = public as $$
declare need text;
begin
  if (new.deleted_at is distinct from old.deleted_at) then return new; end if;
  need := case tg_table_name
            when 'stock_items' then 'stock' when 'wallet_tx' then 'wallet' when 'plans' then 'subscriptions'
            when 'subscriptions' then 'subscriptions' when 'offers' then 'offers' when 'bookings' then 'bookings' end;
  if tg_table_name = 'bookings' and public.has_perm('jobs_create') then return new; end if;
  if not public.has_perm(need) then raise exception 'ليس لديك صلاحية التعديل'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['stock_items','wallet_tx','plans','subscriptions','offers','bookings'] loop
    execute format('create trigger edit_perm before update on public.%I for each row execute function public.tg_edit_perm2()', t);
  end loop;
end $$;

-- stock moves: view by everyone in the center; manual moves need "stock"; job moves come from triggers
create policy stock_moves_sel on public.stock_moves for select to authenticated using (center_id = (select public.my_center()));
create policy stock_moves_ins on public.stock_moves for insert to authenticated
  with check (center_id = (select public.my_center()) and (select public.has_perm('stock')) and job_id is null);
create policy stock_moves_del on public.stock_moves for delete to authenticated
  using (center_id = (select public.my_center()) and (select public.has_perm('stock')) and job_id is null);

create policy recipes_sel on public.service_recipes for select to authenticated using (center_id = (select public.my_center()));
create policy recipes_ins on public.service_recipes for insert to authenticated
  with check (center_id = (select public.my_center()) and (select public.has_perm('stock')));
create policy recipes_upd on public.service_recipes for update to authenticated
  using (center_id = (select public.my_center()) and (select public.has_perm('stock'))) with check (center_id = (select public.my_center()));
create policy recipes_del on public.service_recipes for delete to authenticated
  using (center_id = (select public.my_center()) and (select public.has_perm('stock')));

-- visits: anyone who works on jobs or subscriptions can log a wash; only managers remove
create policy visits_sel on public.sub_visits for select to authenticated using (center_id = (select public.my_center()));
create policy visits_ins on public.sub_visits for insert to authenticated
  with check (center_id = (select public.my_center()) and ((select public.has_perm('jobs_edit')) or (select public.has_perm('subscriptions'))));
create policy visits_upd on public.sub_visits for update to authenticated
  using (center_id = (select public.my_center()) and ((select public.has_perm('jobs_edit')) or (select public.has_perm('subscriptions'))))
  with check (center_id = (select public.my_center()));
create policy visits_del on public.sub_visits for delete to authenticated
  using (center_id = (select public.my_center()) and ((select public.has_perm('subscriptions')) or (select public.has_perm('delete'))));

-- shifts: own shift, managers see all
create policy shifts_sel on public.shifts for select to authenticated
  using (center_id = (select public.my_center()) and (user_id = (select auth.uid()) or (select public.has_perm('reports'))));
create policy shifts_ins on public.shifts for insert to authenticated
  with check (center_id = (select public.my_center()) and user_id = (select auth.uid()) and (select public.has_perm('payments')));
create policy shifts_upd on public.shifts for update to authenticated
  using (center_id = (select public.my_center()) and ((user_id = (select auth.uid()) and closed_at is null) or (select public.has_perm('trash'))))
  with check (center_id = (select public.my_center()));

grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.profiles, public.audit_log from authenticated;
revoke update on public.stock_moves from authenticated;
revoke execute on function public.tg_item_cost(), public.tg_items_stock(), public.tg_job_stock(), public.tg_wallet_payment(), public.tg_edit_perm2()
  from public, anon, authenticated;
