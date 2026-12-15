-- =====================================================================
-- 004 — maintenance reminders, backups, notifications (push), ratings,
--        suppliers, pickup & delivery trips, multi-center platform
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------------------------------------------------------------- platform (selling to other centers)
alter table public.centers
  add column status      text not null default 'active' check (status in ('pending','active','suspended')),
  add column plan        text not null default 'basic',
  add column paid_until  date,
  add column owner_name  text,
  add column owner_phone text,
  add column admin_notes text;

create table public.platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.platform_admins enable row level security;
-- the first manager of the first center owns the platform
insert into public.platform_admins(user_id)
select p.id from public.profiles p join public.centers c on c.id = p.center_id
where p.role = 'manager' order by c.created_at, p.created_at limit 1;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

-- a center that is pending / suspended sees nothing
create or replace function public.my_center() returns uuid
language sql stable security definer set search_path = public as $$
  select p.center_id from public.profiles p join public.centers c on c.id = p.center_id
  where p.id = auth.uid() and p.active and c.status = 'active'
$$;
create or replace function public.my_center_any() returns uuid
language sql stable security definer set search_path = public as $$
  select center_id from public.profiles where id = auth.uid()
$$;
create policy profiles_self on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy centers_self on public.centers for select to authenticated using (id = (select public.my_center_any()));

create or replace function public.platform_centers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'غير مسموح'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select c.id, c.name, c.status, c.plan, c.paid_until, c.owner_name, c.owner_phone, c.admin_notes, c.created_at,
           (select count(*) from public.profiles p where p.center_id = c.id) users,
           (select count(*) from public.customers k where k.center_id = c.id) customers,
           (select count(*) from public.job_orders j where j.center_id = c.id) jobs,
           (select max(j.created_at) from public.job_orders j where j.center_id = c.id) last_job,
           (select p.username from public.profiles p where p.center_id = c.id and p.role = 'manager' order by p.created_at limit 1) manager
    from public.centers c) x), '[]'::jsonb);
end $$;

create or replace function public.platform_set_center(p_id uuid, p_status text, p_paid_until date, p_plan text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'غير مسموح'; end if;
  if p_id = (select center_id from public.profiles where id = auth.uid()) and p_status <> 'active' then
    raise exception 'لا يمكن إيقاف مركزك';
  end if;
  update public.centers set status = p_status, paid_until = p_paid_until, plan = coalesce(nullif(p_plan, ''), plan), admin_notes = p_notes where id = p_id;
end $$;

-- ---------------------------------------------------------------- notifications + web push
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid references public.centers(id) on delete cascade,  -- null = platform admins
  kind       text not null,
  title      text not null,
  body       text,
  url        text,
  perm       text,             -- who should see it (a permission key; 'manager' = managers only)
  created_at timestamptz not null default now()
);
create index on public.notifications(center_id, created_at desc);
alter table public.notifications enable row level security;
create policy notif_sel on public.notifications for select to authenticated using (
  (center_id = (select public.my_center()) and (perm is null or (select public.has_perm(perm))))
  or (center_id is null and (select public.is_platform_admin())));

create table public.push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  center_id  uuid default public.my_center_any() references public.centers(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  ua         text,
  created_at timestamptz not null default now()
);
create index on public.push_subs(user_id);
create index on public.push_subs(center_id);
alter table public.push_subs enable row level security;
create policy push_own_sel on public.push_subs for select to authenticated using (user_id = (select auth.uid()));
create policy push_own_ins on public.push_subs for insert to authenticated with check (user_id = (select auth.uid()));
create policy push_own_upd on public.push_subs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_own_del on public.push_subs for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.notify(p_center uuid, p_kind text, p_title text, p_body text, p_url text, p_perm text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications(center_id, kind, title, body, url, perm) values (p_center, p_kind, p_title, p_body, p_url, p_perm);
end $$;

-- every new notification is handed to the "push" edge function (url + secret live in the vault)
create or replace function public.tg_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_secret';
  if u is not null and s is not null then
    perform net.http_post(url := u, body := jsonb_build_object('id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s));
  end if;
  return null;
exception when others then return null;   -- never block the business action because of a push failure
end $$;
create trigger push after insert on public.notifications for each row execute function public.tg_notification_push();

-- ---------------------------------------------------------------- maintenance reminders
alter table public.cars
  add column service_interval_km integer,
  add column next_service_km     integer,
  add column next_service_date   date,
  add column last_reminded_at    timestamptz;
create index on public.cars(center_id, next_service_date);
alter table public.services add column is_periodic boolean not null default false;
alter table public.customers add column location_url text;

create or replace function public.tg_job_service_due() returns trigger
language plpgsql security definer set search_path = public as $$
declare st jsonb; km int; months int; car record; has_flag boolean; hit boolean;
begin
  if new.section <> 'maint' or new.car_id is null or new.status <> 'delivered' or old.status = 'delivered' then return null; end if;
  select exists(select 1 from public.services where center_id = new.center_id and is_periodic and deleted_at is null) into has_flag;
  if has_flag then
    select exists(select 1 from public.job_items i join public.services s on s.id = i.service_id where i.job_id = new.id and s.is_periodic) into hit;
    if not hit then return null; end if;
  end if;
  select settings into st from public.centers where id = new.center_id;
  select * into car from public.cars where id = new.car_id;
  km := coalesce(car.service_interval_km, (st->'maint'->>'intervalKm')::int, 5000);
  months := coalesce((st->'maint'->>'intervalMonths')::int, 6);
  perform set_config('app.bypass', 'system', true);
  update public.cars set
    odometer = greatest(coalesce(odometer, 0), coalesce(new.odometer, 0)),
    next_service_km = case when new.odometer is not null then new.odometer + km else next_service_km end,
    next_service_date = (current_date + make_interval(months => months))::date,
    last_reminded_at = null
  where id = new.car_id;
  perform set_config('app.bypass', '', true);
  return null;
end $$;
create trigger service_due after update on public.job_orders for each row execute function public.tg_job_service_due();

create view public.cars_due_v with (security_invoker = true) as
select car.id, car.center_id, car.customer_id, car.plate, car.make, car.model, car.odometer, car.next_service_km, car.next_service_date,
       car.last_reminded_at, (car.next_service_date - current_date) as days_left,
       c.name as customer_name, c.phone as customer_phone
from public.cars car join public.customers c on c.id = car.customer_id
where car.deleted_at is null and c.deleted_at is null and car.next_service_date is not null;

-- ---------------------------------------------------------------- ratings
alter table public.job_orders
  add column rating_token text unique default encode(extensions.gen_random_bytes(8), 'hex'),
  add column rating       integer check (rating between 1 and 5),
  add column rating_note  text,
  add column rated_at     timestamptz;

create or replace function public.rating_info(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('center', coalesce(ce.settings->>'appName', ce.name), 'name', split_part(c.name, ' ', 1),
         'number', j.number, 'rated', j.rating is not null, 'rating', j.rating)
  from public.job_orders j join public.customers c on c.id = j.customer_id join public.centers ce on ce.id = j.center_id
  where j.rating_token = p_token and j.deleted_at is null
$$;

create or replace function public.submit_rating(p_token text, p_rating int, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j record; link text;
begin
  select * into j from public.job_orders where rating_token = p_token and deleted_at is null;
  if j.id is null then raise exception 'الرابط غير صحيح'; end if;
  if j.rating is not null then raise exception 'تم استلام تقييمك من قبل، شكراً لك'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'اختر التقييم'; end if;
  perform set_config('app.bypass', 'rating', true);
  update public.job_orders set rating = p_rating, rating_note = left(nullif(trim(p_note), ''), 1000), rated_at = now() where id = j.id;
  perform set_config('app.bypass', '', true);
  if p_rating <= 3 then
    perform public.notify(j.center_id, 'rating', 'تقييم منخفض ' || p_rating || '/5 — أمر #' || j.number,
      coalesce(left(nullif(trim(p_note), ''), 140), 'بدون تعليق'), '#/job/' || j.id, 'manager');
  end if;
  if p_rating >= 4 then select nullif(settings->>'reviewLink', '') into link from public.centers where id = j.center_id; end if;
  return jsonb_build_object('ok', true, 'review_link', link);
end $$;

-- rating updates come from the public page: let them through the edit guards
create or replace function public.tg_edit_perm() returns trigger language plpgsql set search_path = public as $$
declare need text;
begin
  if current_setting('app.bypass', true) in ('rating', 'system') then return new; end if;
  if (new.deleted_at is distinct from old.deleted_at) then return new; end if;
  need := case tg_table_name
            when 'customers' then 'customers_edit'
            when 'cars' then 'customers_edit'
            when 'services' then 'settings'
            when 'technicians' then 'settings'
            when 'payments' then 'payments'
            when 'job_orders' then 'jobs_edit'
            else null end;
  if need = 'jobs_edit' then
    if not (public.has_perm('jobs_edit') or public.has_perm('jobs_approve')) then
      raise exception 'ليس لديك صلاحية التعديل';
    end if;
    return new;
  end if;
  if need is not null and not public.has_perm(need) then
    raise exception 'ليس لديك صلاحية التعديل';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- suppliers
create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name       text not null,
  phone      text,
  notes      text,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.suppliers(center_id);

create table public.supplier_tx (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  kind        text not null check (kind in ('bill','payment','return')),
  amount      numeric(12,2) not null check (amount > 0),
  tx_date     date not null default current_date,
  due_date    date,
  method      text,
  ref         text,
  notes       text,
  photo_path  text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid
);
create index on public.supplier_tx(supplier_id);
create index on public.supplier_tx(center_id, tx_date desc);

create view public.suppliers_v with (security_invoker = true) as
select s.*, coalesce(t.bills, 0) as bills, coalesce(t.paid, 0) as paid,
       coalesce(t.bills, 0) - coalesce(t.paid, 0) as balance, t.next_due, t.last_tx
from public.suppliers s
left join lateral (select sum(amount) filter (where kind = 'bill') bills,
                          sum(amount) filter (where kind in ('payment','return')) paid,
                          min(due_date) filter (where kind = 'bill' and due_date >= current_date) next_due,
                          max(tx_date) last_tx
                   from public.supplier_tx where supplier_id = s.id and deleted_at is null) t on true;

-- ---------------------------------------------------------------- pickup & delivery trips
create table public.trips (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null default public.my_center() references public.centers(id) on delete cascade,
  kind         text not null check (kind in ('pickup','delivery')),
  job_id       uuid references public.job_orders(id) on delete set null,
  booking_id   uuid references public.bookings(id) on delete set null,
  customer_id  uuid references public.customers(id) on delete set null,
  name         text,
  phone        text,
  address      text,
  location_url text,
  trip_date    date not null default current_date,
  slot         text,
  driver_id    uuid references public.technicians(id) on delete set null,
  status       text not null default 'pending' check (status in ('pending','done','failed')),
  photo_path   text,
  notes        text,
  done_at      timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid
);
create index on public.trips(center_id, trip_date);
create index on public.trips(job_id);
create index on public.trips(booking_id);
create index on public.trips(customer_id);
create index on public.trips(driver_id);

-- ---------------------------------------------------------------- backups
create table public.backups (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  kind       text not null default 'auto' check (kind in ('auto','manual')),
  size_bytes integer,
  data       jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.backups(center_id, created_at desc);
alter table public.backups enable row level security;
create policy backups_sel on public.backups for select to authenticated
  using (center_id = (select public.my_center()) and (select public.has_perm('settings')));

create or replace function public.make_backup(p_center uuid, p_kind text default 'auto') returns uuid
language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb; t text; rows jsonb; bid uuid;
begin
  foreach t in array array['centers','profiles','customers','cars','services','technicians','job_orders','job_items','job_photos','payments',
                           'plans','subscriptions','sub_visits','wallet_tx','offers','bookings','shifts','stock_items','stock_moves','service_recipes',
                           'expense_categories','expenses','suppliers','supplier_tx','trips'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s = $1', t,
                   case when t = 'centers' then 'id' else 'center_id' end) into rows using p_center;
    d := d || jsonb_build_object(t, rows);
  end loop;
  insert into public.backups(center_id, kind, size_bytes, data) values (p_center, p_kind, octet_length(d::text), d) returning id into bid;
  delete from public.backups where center_id = p_center and id not in (
    select id from public.backups where center_id = p_center order by created_at desc limit 8);
  return bid;
end $$;

create or replace function public.backup_now() returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('settings') or public.my_center() is null then raise exception 'ليس لديك صلاحية'; end if;
  return public.make_backup(public.my_center(), 'manual');
end $$;

create or replace function public.weekly_backups() returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  for c in select id from public.centers where status = 'active' loop
    perform public.make_backup(c.id, 'auto');
    perform public.notify(c.id, 'backup', 'النسخة الاحتياطية الأسبوعية جاهزة', 'حمّل ملف Excel واحفظه عندك', '#/backups', 'manager');
  end loop;
end $$;

-- ---------------------------------------------------------------- daily alerts (cron)
create or replace function public.daily_alerts() returns void
language plpgsql security definer set search_path = public as $$
declare c record; n int;
begin
  for c in select id from public.centers where status = 'active' loop
    select count(*) into n from public.subscriptions where center_id = c.id and deleted_at is null and status = 'active'
      and ends_on between current_date and current_date + 3;
    if n > 0 then perform public.notify(c.id, 'subs', n || ' اشتراك ينتهي خلال 3 أيام', 'راجعهم وأرسل تذكير التجديد', '#/subs?tab=list', 'subscriptions'); end if;
    select count(*) into n from public.cars where center_id = c.id and deleted_at is null and last_reminded_at is null
      and next_service_date between current_date - 30 and current_date + 7;
    if n > 0 then perform public.notify(c.id, 'service', n || ' سيارة مستحقة صيانة دورية', 'أرسل تذكير الصيانة للعملاء', '#/reminders', 'customers_edit'); end if;
    select count(*) into n from public.supplier_tx where center_id = c.id and deleted_at is null and kind = 'bill' and due_date = current_date;
    if n > 0 then perform public.notify(c.id, 'supplier', n || ' فاتورة مورد مستحقة اليوم', null, '#/suppliers', 'suppliers'); end if;
    select count(*) into n from public.trips where center_id = c.id and deleted_at is null and status = 'pending' and trip_date = current_date;
    if n > 0 then perform public.notify(c.id, 'trips', n || ' مشوار استلام/توصيل اليوم', null, '#/trips', 'jobs_edit'); end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- event triggers → notifications
create or replace function public.tg_notify_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare oh numeric; mn numeric; nm text;
begin
  if tg_table_name = 'bookings' and tg_op = 'INSERT' and new.source = 'web' then
    perform public.notify(new.center_id, 'booking', 'حجز جديد: ' || new.name, to_char(new.booking_date, 'YYYY-MM-DD') || coalesce(' · ' || new.slot, ''), '#/bookings', 'bookings');
  elsif tg_table_name = 'job_orders' and tg_op = 'UPDATE' and new.status = 'pending_approval' and old.status <> 'pending_approval' then
    perform public.notify(new.center_id, 'approval', 'أمر شغل #' || new.number || ' ينتظر الاعتماد', null, '#/job/' || new.id, 'jobs_approve');
  elsif tg_table_name = 'shifts' and tg_op = 'UPDATE' and new.closed_at is not null and old.closed_at is null and abs(coalesce(new.diff, 0)) >= 1 then
    select full_name into nm from public.profiles where id = new.user_id;
    perform public.notify(new.center_id, 'shift', 'فرق في تقفيل وردية ' || coalesce(nm, ''), 'الفرق: ' || new.diff, '#/shift', 'manager');
  elsif tg_table_name = 'stock_moves' and tg_op = 'INSERT' and new.qty < 0 then
    select coalesce(sum(qty), 0) into oh from public.stock_moves where item_id = new.item_id;
    select min_qty, name into mn, nm from public.stock_items where id = new.item_id;
    if oh <= mn and oh - new.qty > mn then
      perform public.notify(new.center_id, 'stock', 'المخزن: ' || nm || ' قرب يخلص', 'الرصيد ' || oh, '#/stock', 'stock');
    end if;
  elsif tg_table_name = 'centers' and tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(null, 'signup', 'طلب اشتراك مركز جديد: ' || new.name, coalesce(new.owner_name, '') || ' ' || coalesce(new.owner_phone, ''), '#/platform', null);
  end if;
  return null;
exception when others then return null;
end $$;
create trigger notify_events after insert on public.bookings for each row execute function public.tg_notify_events();
create trigger notify_events after update on public.job_orders for each row execute function public.tg_notify_events();
create trigger notify_events after update on public.shifts for each row execute function public.tg_notify_events();
create trigger notify_events after insert on public.stock_moves for each row execute function public.tg_notify_events();
create trigger notify_events after insert on public.centers for each row execute function public.tg_notify_events();

-- ---------------------------------------------------------------- RLS / triggers for the new business tables
do $$
declare r record;
begin
  for r in select * from (values
      ('suppliers',   'suppliers', 'suppliers'),
      ('supplier_tx', 'suppliers', 'suppliers'),
      ('trips',       null,        null)
    ) as v(t, view_perm, edit_perm)
  loop
    execute format('create trigger lock_center before update on public.%I for each row execute function public.tg_lock_center()', r.t);
    execute format('create trigger soft_delete before update on public.%I for each row execute function public.tg_soft_delete()', r.t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', r.t);
    execute format('alter table public.%I enable row level security', r.t);
    execute format($f$create policy %1$s_sel on public.%1$I for select to authenticated
      using (center_id = (select public.my_center()) and (deleted_at is null or (select public.has_perm('trash'))) %2$s)$f$, r.t,
      case when r.view_perm is null then '' else format('and (select public.has_perm(%L))', r.view_perm) end);
    execute format($f$create policy %1$s_ins on public.%1$I for insert to authenticated
      with check (center_id = (select public.my_center()) and %2$s)$f$, r.t,
      case when r.edit_perm is null then '((select public.has_perm(''jobs_create'')) or (select public.has_perm(''jobs_edit'')) or (select public.has_perm(''bookings'')))'
           else format('(select public.has_perm(%L))', r.edit_perm) end);
    execute format($f$create policy %1$s_upd on public.%1$I for update to authenticated
      using (center_id = (select public.my_center()) and %2$s) with check (center_id = (select public.my_center()))$f$, r.t,
      case when r.edit_perm is null then '((select public.has_perm(''jobs_create'')) or (select public.has_perm(''jobs_edit'')) or (select public.has_perm(''bookings'')))'
           else format('(select public.has_perm(%L))', r.edit_perm) end);
    execute format($f$create policy %1$s_del on public.%1$I for delete to authenticated
      using (center_id = (select public.my_center()) and (select public.has_perm('trash')))$f$, r.t);
  end loop;
end $$;

-- ---------------------------------------------------------------- grants
grant select, insert, update, delete on public.suppliers, public.supplier_tx, public.trips, public.push_subs to authenticated;
grant select on public.notifications, public.backups, public.suppliers_v, public.cars_due_v to authenticated;
revoke all on public.suppliers_v, public.cars_due_v from anon;
revoke all on public.notifications, public.backups, public.push_subs, public.platform_admins, public.suppliers, public.supplier_tx, public.trips from anon;
revoke all on public.platform_admins from authenticated;

revoke execute on function public.notify(uuid, text, text, text, text, text), public.make_backup(uuid, text), public.weekly_backups(), public.daily_alerts(),
  public.tg_notification_push(), public.tg_job_service_due(), public.tg_notify_events() from public, anon, authenticated;
revoke execute on function public.platform_centers(), public.platform_set_center(uuid, text, date, text, text), public.backup_now(),
  public.is_platform_admin(), public.my_center_any() from public, anon;
grant execute on function public.platform_centers(), public.platform_set_center(uuid, text, date, text, text), public.backup_now(),
  public.is_platform_admin(), public.my_center_any() to authenticated;
revoke execute on function public.rating_info(text), public.submit_rating(text, int, text) from public;
grant execute on function public.rating_info(text), public.submit_rating(text, int, text) to anon, authenticated;

-- ---------------------------------------------------------------- server-side secrets (service role only)
create table public.app_secrets (name text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

-- ---------------------------------------------------------------- schedules (Cairo = UTC+2)
select cron.schedule('sc-daily-alerts', '0 7 * * *', 'select public.daily_alerts()');
select cron.schedule('sc-weekly-backup', '0 6 * * 5', 'select public.weekly_backups()');
