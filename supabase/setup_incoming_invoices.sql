-- Gelen faturalar (taslak hakediş). Borç / 1 nci / 2 nci işleme alınca yazılır.
-- Supabase SQL Editor'da bir kez Run.

create table if not exists public.incoming_hakedis (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  year_month text not null,
  contractor_id text,
  contractor_name text not null,
  tax_no text,
  invoice_no text not null,
  issue_date date not null,
  net_amount numeric not null default 0,
  gross_amount numeric not null default 0,
  send_kind text not null default 'E-ARŞİV',
  status text not null default 'pending',
  posted_invoice_id uuid,
  notes text
);

alter table public.incoming_hakedis
  drop constraint if exists incoming_hakedis_status_chk;
alter table public.incoming_hakedis
  add constraint incoming_hakedis_status_chk
  check (status in ('pending', 'posted'));

create index if not exists incoming_hakedis_ym_status_idx
  on public.incoming_hakedis (year_month, status);

alter table public.incoming_hakedis enable row level security;

drop policy if exists incoming_hakedis_select on public.incoming_hakedis;
drop policy if exists incoming_hakedis_write on public.incoming_hakedis;

create policy incoming_hakedis_select on public.incoming_hakedis
  for select to authenticated
  using (public.can_view_module('subcontractors'));

create policy incoming_hakedis_write on public.incoming_hakedis
  for all to authenticated
  using (public.can_edit_module('subcontractors'))
  with check (public.can_edit_module('subcontractors'));

revoke all on table public.incoming_hakedis from anon, public;
grant select, insert, update, delete on table public.incoming_hakedis to authenticated;

-- Muhasebe beklenen tutarı görebilsin (satır yazmaz).
drop policy if exists incoming_expect_rental on public.rental_settlements;
create policy incoming_expect_rental on public.rental_settlements
  for select to authenticated
  using (public.can_view_module('subcontractors'));

drop policy if exists incoming_expect_trip on public.trip_settlements;
create policy incoming_expect_trip on public.trip_settlements
  for select to authenticated
  using (public.can_view_module('subcontractors'));

drop policy if exists incoming_expect_plates on public.trip_fleet_plates;
create policy incoming_expect_plates on public.trip_fleet_plates
  for select to authenticated
  using (public.can_view_module('subcontractors'));

-- Bir kez e-fatura olan kart e-arşive dönmez.
alter table public.subcontractors add column if not exists send_kind text;

-- Kart id’si 73 gibi sayı; uuid değil.
alter table public.incoming_hakedis
  alter column contractor_id type text using contractor_id::text;
