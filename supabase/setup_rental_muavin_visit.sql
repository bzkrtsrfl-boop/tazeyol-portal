-- Muavin ücreti plakada durur (kaldırılana kadar her aya kopyalanır).
-- Nokta primi app_settings.rental_visit_units ile 6 ayda bir güncellenir.
-- SQL Editor'da bir kez Run.

alter table public.fleet_vehicles
  add column if not exists muavin_fee numeric not null default 0;

alter table public.rental_settlements
  add column if not exists muavin_fee numeric not null default 0;
