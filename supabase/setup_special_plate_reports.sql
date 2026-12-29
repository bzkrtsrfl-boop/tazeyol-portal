-- Özel plaka rapor arşivi. Kasa, cari ve hakediş bu tablodan yazılmaz.
-- Supabase SQL Editor'da bir kez Run.

create table if not exists public.special_plate_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  plate text not null,
  plate_key text not null,
  year_month text not null,
  locked boolean not null default false,
  kalan numeric not null default 0,
  report jsonb not null default '{}'::jsonb,
  locked_at timestamptz,
  locked_by uuid
);

alter table public.special_plate_reports add column if not exists updated_at timestamptz not null default now();
alter table public.special_plate_reports add column if not exists plate_key text;
alter table public.special_plate_reports add column if not exists locked boolean not null default false;
alter table public.special_plate_reports add column if not exists kalan numeric not null default 0;
alter table public.special_plate_reports add column if not exists report jsonb not null default '{}'::jsonb;
alter table public.special_plate_reports add column if not exists locked_at timestamptz;
alter table public.special_plate_reports add column if not exists locked_by uuid;

update public.special_plate_reports
set plate_key = upper(replace(trim(plate), ' ', ''))
where plate_key is null or plate_key = '';

alter table public.special_plate_reports alter column plate_key set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'special_plate_reports_plate_month_key'
  ) then
    alter table public.special_plate_reports
      add constraint special_plate_reports_plate_month_key unique (plate_key, year_month);
  end if;
end $$;

create index if not exists special_plate_reports_month_idx
  on public.special_plate_reports (year_month desc);

alter table public.special_plate_reports enable row level security;

drop policy if exists staff_select on public.special_plate_reports;
drop policy if exists admin_insert on public.special_plate_reports;
drop policy if exists admin_update on public.special_plate_reports;
drop policy if exists admin_delete on public.special_plate_reports;
drop policy if exists reporter_select on public.special_plate_reports;

create policy staff_select on public.special_plate_reports
  for select to authenticated
  using (public.is_admin() or public.is_reporter());
create policy admin_insert on public.special_plate_reports
  for insert to authenticated
  with check (public.is_admin());
create policy admin_update on public.special_plate_reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());
create policy admin_delete on public.special_plate_reports
  for delete to authenticated
  using (public.is_admin());

revoke all on table public.special_plate_reports from anon, public;
grant select, insert, update, delete on table public.special_plate_reports to authenticated;
