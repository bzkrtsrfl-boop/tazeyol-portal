-- Planlı ödemeler. SQL Editor'da bir kez çalıştırın.
-- Ay açılınca yalnız o ayın taksidi gider olarak açılır. Gelecek aylar fatura yazmaz.

create table if not exists public.payment_plans (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  payee text not null default '',
  category text not null default 'rent_utility',
  first_due date not null,
  installment_count integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_plan_steps (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.payment_plans(id) on delete cascade,
  from_date date not null,
  amount numeric not null
);

create table if not exists public.payment_plan_dues (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.payment_plans(id) on delete cascade,
  due_date date not null,
  amount numeric not null,
  invoice_id bigint,
  status text not null default 'scheduled',
  unique (plan_id, due_date)
);

alter table public.payment_plans enable row level security;
alter table public.payment_plan_steps enable row level security;
alter table public.payment_plan_dues enable row level security;

drop policy if exists staff_select on public.payment_plans;
drop policy if exists admin_insert on public.payment_plans;
drop policy if exists admin_update on public.payment_plans;
drop policy if exists admin_delete on public.payment_plans;
create policy staff_select on public.payment_plans for select to authenticated using (public.is_staff());
create policy admin_insert on public.payment_plans for insert to authenticated with check (public.is_admin());
create policy admin_update on public.payment_plans for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_delete on public.payment_plans for delete to authenticated using (public.is_admin());

drop policy if exists staff_select on public.payment_plan_steps;
drop policy if exists admin_insert on public.payment_plan_steps;
drop policy if exists admin_update on public.payment_plan_steps;
drop policy if exists admin_delete on public.payment_plan_steps;
create policy staff_select on public.payment_plan_steps for select to authenticated using (public.is_staff());
create policy admin_insert on public.payment_plan_steps for insert to authenticated with check (public.is_admin());
create policy admin_update on public.payment_plan_steps for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_delete on public.payment_plan_steps for delete to authenticated using (public.is_admin());

drop policy if exists staff_select on public.payment_plan_dues;
drop policy if exists admin_insert on public.payment_plan_dues;
drop policy if exists admin_update on public.payment_plan_dues;
drop policy if exists admin_delete on public.payment_plan_dues;
create policy staff_select on public.payment_plan_dues for select to authenticated using (public.is_staff());
create policy admin_insert on public.payment_plan_dues for insert to authenticated with check (public.is_admin());
create policy admin_update on public.payment_plan_dues for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_delete on public.payment_plan_dues for delete to authenticated using (public.is_admin());

revoke all on table public.payment_plans from anon, public;
revoke all on table public.payment_plan_steps from anon, public;
revoke all on table public.payment_plan_dues from anon, public;
grant select, insert, update, delete on table public.payment_plans to authenticated;
grant select, insert, update, delete on table public.payment_plan_steps to authenticated;
grant select, insert, update, delete on table public.payment_plan_dues to authenticated;

-- Fatura numarası 1865 gibi sayıdır. Eski uuid sütunu bu sayıyı kabul etmez.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'payment_plan_dues'
      and column_name = 'invoice_id'
      and udt_name = 'uuid'
  ) then
    alter table public.payment_plan_dues
      alter column invoice_id type bigint using null::bigint;
  end if;
end $$;
