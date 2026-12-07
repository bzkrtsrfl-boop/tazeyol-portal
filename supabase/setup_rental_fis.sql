-- Son kesilen mutabakat fişi. Gelen fatura bu tutara bakar, ilk fişe değil.
-- Supabase SQL Editor'da bir kez Run.

alter table public.rental_settlements
  add column if not exists fis_issued_at timestamptz;

alter table public.rental_settlements
  add column if not exists fis_payable numeric;
