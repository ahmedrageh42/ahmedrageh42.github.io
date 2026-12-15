-- =====================================================================
-- 003 — Expenses, daily wages, salaries and advances
-- =====================================================================
alter table public.technicians
  add column pay_type       text not null default 'daily' check (pay_type in ('daily','monthly','none')),
  add column daily_rate     numeric(12,2) not null default 0,
  add column monthly_salary numeric(12,2) not null default 0;

create table public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null default public.my_center() references public.centers(id) on delete cascade,
  name       text not null,
  kind       text not null default 'expense' check (kind in ('expense','daily','salary','advance')),
  active     boolean not null default true,
  sort       integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index on public.expense_categories(center_id);

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null default public.my_center() references public.centers(id) on delete cascade,
  category_id   uuid references public.expense_categories(id) on delete set null,
  kind          text not null default 'expense' check (kind in ('expense','daily','salary','advance')),
  amount        numeric(12,2) not null check (amount > 0),
  method        text not null default 'cash',
  spent_on      date not null default current_date,
  technician_id uuid references public.technicians(id) on delete set null,
  period        text,             -- 'YYYY-MM' for salaries and advances
  days          numeric(6,2),     -- daily wages: number of days
  rate          numeric(12,2),    -- daily wages: rate per day
  notes         text,
  photo_path    text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid
);
create index on public.expenses(center_id, spent_on desc);
create index on public.expenses(category_id);
create index on public.expenses(technician_id);
create index on public.expenses(center_id, period);

-- default categories for every center (existing and new)
create or replace function public.seed_expense_categories(p_center uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.expense_categories(center_id, name, kind, sort)
  select p_center, n, k, s from (values
    ('يوميات العمال','daily',1), ('مرتبات','salary',2), ('سلف','advance',3),
    ('إيجار','expense',10), ('كهرباء ومياه','expense',11), ('مستلزمات ومواد','expense',12),
    ('صيانة معدات','expense',13), ('مواصلات','expense',14), ('بوفيه وضيافة','expense',15),
    ('تسويق وإعلانات','expense',16), ('أخرى','expense',99)) v(n, k, s)
  where not exists (select 1 from public.expense_categories where center_id = p_center)
$$;
revoke execute on function public.seed_expense_categories(uuid) from public, anon, authenticated;
select public.seed_expense_categories(id) from public.centers;

create or replace function public.tg_center_seed() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.seed_expense_categories(new.id); return null; end $$;
revoke execute on function public.tg_center_seed() from public, anon, authenticated;
create trigger seed_categories after insert on public.centers for each row execute function public.tg_center_seed();

-- generic triggers, RLS
do $$
declare t text;
begin
  foreach t in array array['expense_categories','expenses'] loop
    execute format('create trigger lock_center before update on public.%I for each row execute function public.tg_lock_center()', t);
    execute format('create trigger soft_delete before update on public.%I for each row execute function public.tg_soft_delete()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($f$create policy %1$s_sel on public.%1$I for select to authenticated
      using (center_id = (select public.my_center()) and (deleted_at is null or (select public.has_perm('trash')))
             and ((select public.has_perm('expenses')) or (select public.has_perm('reports'))))$f$, t);
    execute format($f$create policy %1$s_ins on public.%1$I for insert to authenticated
      with check (center_id = (select public.my_center()) and (select public.has_perm('expenses')))$f$, t);
    execute format($f$create policy %1$s_upd on public.%1$I for update to authenticated
      using (center_id = (select public.my_center()) and (select public.has_perm('expenses'))) with check (center_id = (select public.my_center()))$f$, t);
    execute format($f$create policy %1$s_del on public.%1$I for delete to authenticated
      using (center_id = (select public.my_center()) and (select public.has_perm('trash')))$f$, t);
  end loop;
end $$;

grant select, insert, update, delete on public.expense_categories, public.expenses to authenticated;
revoke all on public.expense_categories, public.expenses from anon;
