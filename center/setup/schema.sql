-- =====================================================================
-- Service Center App — Database schema (Phase 1, multi-center ready)
-- Every business table carries center_id so the same database can later
-- serve several centers (subscription model).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- centers
create table public.centers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  settings   jsonb not null default '{}'::jsonb,
  job_seq    integer not null default 0,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- profiles (app users)
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  center_id  uuid not null references public.centers(id) on delete cascade,
  username   text not null unique,
  full_name  text not null,
  role       text not null default 'reception'
             check (role in ('manager','supervisor','reception','technician','cashier','wash')),
  perms      jsonb not null default '{}'::jsonb,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.profiles(center_id);

-- ---------------------------------------------------------------- helpers
create or replace function public.my_center() returns uuid
language sql stable security definer set search_path = public as $$
  select center_id from public.profiles where id = auth.uid() and active
$$;

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select role = 'manager' or coalesce((perms ->> p)::boolean, false)
    from public.profiles where id = auth.uid() and active
  ), false)
$$;

-- Arabic-friendly normalisation for searching names / plates
create or replace function public.norm_ar(t text) returns text
language sql immutable as $$
  select lower(regexp_replace(translate(coalesce(t,''), 'أإآىةـ', 'ااايه'), '[\s\-_/.]+', '', 'g'))
$$;

-- ---------------------------------------------------------------- customers
create table public.customers (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name         text not null,
  phone        text,
  phone2       text,
  phase        text,      -- المرحلة
  building     text,      -- العمارة
  floor        text,      -- الدور
  apartment    text,      -- الشقة
  address_text text,      -- عنوان حر
  loyalty_card text,
  notes        text,
  name_norm    text generated always as (public.norm_ar(name)) stored,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid
);
create index on public.customers(center_id, name_norm);
create index on public.customers(center_id, phone);
create index on public.customers(center_id, phase, building);

-- ---------------------------------------------------------------- cars
create table public.cars (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  plate       text,
  make        text,
  model       text,
  year        integer,
  color       text,
  vin         text,
  odometer    integer,
  notes       text,
  plate_norm  text generated always as (public.norm_ar(plate)) stored,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid
);
create index on public.cars(center_id, plate_norm);
create index on public.cars(customer_id);

-- ---------------------------------------------------------------- catalog
create table public.services (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  section    text not null check (section in ('maint','wash')),
  name       text not null,
  price      numeric(12,2),           -- null = السعر يُكتب يدوياً
  active     boolean not null default true,
  sort       integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.services(center_id, section);

create table public.technicians (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name       text not null,
  section    text check (section in ('maint','wash')),
  phone      text,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);

-- ---------------------------------------------------------------- job orders
create table public.job_orders (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null default public.my_center() references public.centers(id) on delete cascade,
  number          integer,
  section         text not null check (section in ('maint','wash')),
  customer_id     uuid not null references public.customers(id),
  car_id          uuid references public.cars(id),
  odometer        integer,
  technician_id   uuid references public.technicians(id),
  technician_name text,
  status          text not null default 'new'
                  check (status in ('new','in_progress','pending_approval','approved','rejected','delivered','cancelled')),
  complaint       text,
  notes           text,
  discount        numeric(12,2) not null default 0,
  review_note     text,
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  delivered_at    timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid,
  unique (center_id, number)
);
create index on public.job_orders(center_id, created_at desc);
create index on public.job_orders(customer_id);
create index on public.job_orders(car_id);
create index on public.job_orders(center_id, status);

create table public.job_items (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  job_id      uuid not null references public.job_orders(id) on delete cascade,
  kind        text not null default 'service' check (kind in ('service','part','labor','other')),
  service_id  uuid references public.services(id),
  description text not null,
  qty         numeric(12,2) not null default 1,
  unit_price  numeric(12,2) not null default 0,
  unit_cost   numeric(12,2),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.job_items(job_id);

create table public.job_photos (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  job_id     uuid not null references public.job_orders(id) on delete cascade,
  path       text not null,
  stage      text not null default 'before' check (stage in ('before','after','other')),
  caption    text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.job_photos(job_id);

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null default public.my_center() references public.centers(id) on delete cascade,
  job_id      uuid references public.job_orders(id) on delete cascade,
  customer_id uuid references public.customers(id),
  amount      numeric(12,2) not null check (amount <> 0),
  method      text not null default 'cash',
  notes       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid
);
create index on public.payments(job_id);
create index on public.payments(center_id, created_at desc);

-- ---------------------------------------------------------------- audit log
create table public.audit_log (
  id         bigserial primary key,
  center_id  uuid,
  table_name text not null,
  row_id     uuid,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  user_id    uuid default auth.uid(),
  at         timestamptz not null default now()
);
create index on public.audit_log(center_id, at desc);
create index on public.audit_log(row_id);

-- =====================================================================
-- Triggers
-- =====================================================================

-- updated_at
create or replace function public.tg_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger touch before update on public.customers  for each row execute function public.tg_touch();
create trigger touch before update on public.cars       for each row execute function public.tg_touch();
create trigger touch before update on public.job_orders for each row execute function public.tg_touch();

-- never allow moving a row to another center
create or replace function public.tg_lock_center() returns trigger language plpgsql as $$
begin
  if new.center_id is distinct from old.center_id then
    raise exception 'لا يمكن تغيير المركز';
  end if;
  return new;
end $$;

-- soft delete / restore needs permission
create or replace function public.tg_soft_delete() returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if not public.has_perm(case when tg_table_name = 'job_photos' then 'photos_delete' else 'delete' end) then
      raise exception 'ليس لديك صلاحية الحذف';
    end if;
    new.deleted_by := auth.uid();
  elsif new.deleted_at is null and old.deleted_at is not null then
    if not public.has_perm('trash') then
      raise exception 'الاستعادة من السلة للمدير فقط';
    end if;
    new.deleted_by := null;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['customers','cars','services','technicians','job_orders','job_photos','payments'] loop
    execute format('create trigger lock_center before update on public.%I for each row execute function public.tg_lock_center()', t);
    execute format('create trigger soft_delete before update on public.%I for each row execute function public.tg_soft_delete()', t);
  end loop;
end $$;

-- job number per center
create or replace function public.tg_job_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.centers set job_seq = job_seq + 1 where id = new.center_id returning job_seq into new.number;
  return new;
end $$;
create trigger job_number before insert on public.job_orders for each row execute function public.tg_job_number();

-- workflow rules for job orders
create or replace function public.tg_job_rules() returns trigger language plpgsql as $$
declare locked constant text[] := array['approved','delivered','cancelled'];
begin
  -- approve / reject only by reviewers
  if new.status is distinct from old.status and new.status in ('approved','rejected','cancelled')
     and not public.has_perm('jobs_approve') then
    raise exception 'الاعتماد أو الرفض أو الإلغاء للمدير/المشرف فقط';
  end if;
  if new.status is distinct from old.status and new.status in ('approved','rejected') then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  if new.status = 'delivered' and old.status <> 'delivered' then
    new.delivered_at := now();
  end if;
  -- a locked order can only be changed by a reviewer (soft delete handled elsewhere)
  if old.status = any(locked) and not public.has_perm('jobs_approve')
     and (new.status, new.section, new.customer_id, new.car_id, new.discount, new.notes, new.complaint, new.technician_id, new.technician_name, new.odometer)
         is distinct from
         (old.status, old.section, old.customer_id, old.car_id, old.discount, old.notes, old.complaint, old.technician_id, old.technician_name, old.odometer)
     and not (old.status = 'approved' and new.status = 'delivered' and public.has_perm('jobs_edit')) then
    raise exception 'أمر الشغل معتمد ومقفول — التعديل يحتاج مدير';
  end if;
  return new;
end $$;
create trigger job_rules before update on public.job_orders for each row execute function public.tg_job_rules();

-- items of a locked order can only be changed by a reviewer
create or replace function public.tg_item_rules() returns trigger language plpgsql as $$
declare st text; jid uuid;
begin
  jid := coalesce(new.job_id, old.job_id);
  select status into st from public.job_orders where id = jid;
  if st in ('approved','delivered','cancelled') and not public.has_perm('jobs_approve') then
    raise exception 'أمر الشغل معتمد ومقفول — التعديل يحتاج مدير';
  end if;
  return coalesce(new, old);
end $$;
create trigger item_rules before insert or update or delete on public.job_items
  for each row execute function public.tg_item_rules();

-- audit
create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  -- the job counter on centers changes with every new order: not worth logging
  if tg_table_name = 'centers' and tg_op = 'UPDATE' and (o - 'job_seq') = (n - 'job_seq') then
    return new;
  end if;
  insert into public.audit_log(center_id, table_name, row_id, action, old_data, new_data, user_id)
  values (coalesce((n->>'center_id')::uuid, (o->>'center_id')::uuid, (n->>'id')::uuid),
          tg_table_name, coalesce((n->>'id')::uuid, (o->>'id')::uuid),
          case
            when tg_op = 'UPDATE' and o->>'deleted_at' is null and n->>'deleted_at' is not null then 'DELETE_SOFT'
            when tg_op = 'UPDATE' and o->>'deleted_at' is not null and n->>'deleted_at' is null then 'RESTORE'
            when tg_op = 'UPDATE' and o->>'status' is distinct from n->>'status' then 'STATUS'
            else tg_op end,
          o, n, auth.uid());
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['centers','profiles','customers','cars','services','technicians','job_orders','job_items','job_photos','payments'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
  end loop;
end $$;

-- =====================================================================
-- Views (security_invoker => RLS of the caller applies)
-- =====================================================================
create view public.jobs_v with (security_invoker = true) as
select j.*,
       c.name  as customer_name, c.phone as customer_phone,
       c.phase, c.building, c.floor, c.apartment,
       car.plate, car.make, car.model,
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

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.centers     enable row level security;
alter table public.profiles    enable row level security;
alter table public.customers   enable row level security;
alter table public.cars        enable row level security;
alter table public.services    enable row level security;
alter table public.technicians enable row level security;
alter table public.job_orders  enable row level security;
alter table public.job_items   enable row level security;
alter table public.job_photos  enable row level security;
alter table public.payments    enable row level security;
alter table public.audit_log   enable row level security;

-- centers
create policy centers_sel on public.centers for select to authenticated using (id = public.my_center());
create policy centers_upd on public.centers for update to authenticated
  using (id = public.my_center() and public.has_perm('settings'))
  with check (id = public.my_center());

-- profiles: everyone in the center can see names; only user admins change them (writes go via edge function)
create policy profiles_sel on public.profiles for select to authenticated using (center_id = public.my_center());
-- no insert/update/delete policies: profile changes go only through the admin-users edge function

-- generic macro for business tables
do $$
declare r record;
begin
  for r in select * from (values
      ('customers',   'customers_view', 'customers_edit'),
      ('cars',        'customers_view', 'customers_edit'),
      ('services',    null,             'settings'),
      ('technicians', null,             'settings'),
      ('job_orders',  null,             'jobs_create'),
      ('job_photos',  null,             null),
      ('payments',    'payments',       'payments')
    ) as v(t, view_perm, edit_perm)
  loop
    execute format($f$create policy %1$s_sel on public.%1$I for select to authenticated
      using (center_id = public.my_center() and (deleted_at is null or public.has_perm('trash'))
             %2$s)$f$, r.t,
      case when r.view_perm is null then '' else format('and public.has_perm(%L)', r.view_perm) end);
    execute format($f$create policy %1$s_ins on public.%1$I for insert to authenticated
      with check (center_id = public.my_center() %2$s)$f$, r.t,
      case when r.edit_perm is null then '' else format('and public.has_perm(%L)', r.edit_perm) end);
    execute format($f$create policy %1$s_upd on public.%1$I for update to authenticated
      using (center_id = public.my_center()) with check (center_id = public.my_center())$f$, r.t);
    execute format($f$create policy %1$s_del on public.%1$I for delete to authenticated
      using (center_id = public.my_center() and public.has_perm('trash'))$f$, r.t);
  end loop;
end $$;

-- extra edit checks for updates (soft-delete trigger already guards deletes)
create or replace function public.tg_edit_perm() returns trigger language plpgsql as $$
declare need text;
begin
  -- pure soft-delete / restore is checked by tg_soft_delete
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
    -- workflow changes: editors or reviewers; field rules live in tg_job_rules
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
do $$
declare t text;
begin
  foreach t in array array['customers','cars','services','technicians','payments','job_orders'] loop
    execute format('create trigger edit_perm before update on public.%I for each row execute function public.tg_edit_perm()', t);
  end loop;
end $$;

-- job items follow their order
create policy job_items_sel on public.job_items for select to authenticated using (center_id = public.my_center());
create policy job_items_ins on public.job_items for insert to authenticated
  with check (center_id = public.my_center() and (public.has_perm('jobs_create') or public.has_perm('jobs_edit')));
create policy job_items_upd on public.job_items for update to authenticated
  using (center_id = public.my_center() and public.has_perm('jobs_edit')) with check (center_id = public.my_center());
create policy job_items_del on public.job_items for delete to authenticated
  using (center_id = public.my_center() and (public.has_perm('jobs_edit') or public.has_perm('jobs_create')));

-- audit log: managers only, read-only
create policy audit_sel on public.audit_log for select to authenticated
  using (center_id = public.my_center() and public.has_perm('audit'));

-- =====================================================================
-- Storage: private bucket "photos", path = <center_id>/<job_id>/<file>
-- =====================================================================
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = public.my_center()::text);
create policy photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = public.my_center()::text);
create policy photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = public.my_center()::text
         and public.has_perm('trash'));

-- =====================================================================
-- Grants
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke insert, update, delete on public.profiles from authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
revoke all on public.centers from anon;
revoke all on all tables in schema public from anon;
grant execute on function public.my_center(), public.has_perm(text), public.norm_ar(text) to authenticated;
