-- Araç Filosu: yakıt bizden işareti. SQL Editor'da bir kez Run.
alter table public.fleet_vehicles add column if not exists fuel_from_us boolean not null default false;
