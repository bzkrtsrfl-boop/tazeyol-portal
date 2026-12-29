-- Gider kaydında firma adı ve açıklama ayrı dursun. SQL Editor'da bir kez Run.
alter table public.invoices
  add column if not exists supplier_name text;

alter table public.invoices
  add column if not exists description text;
