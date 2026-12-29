-- Taksitli taşeron avansında ilk mahsup tarihi. SQL Editor'da bir kez Run.
alter table public.advance_payments
  add column if not exists first_cut_date date;
