-- Yetki sıkılaştırma. SQL Editor'da bu dosyanın TAMAMINI bir kez Run edin.
-- Saha hesabı menüsünde olmayan gider, avans ve ödeme planını okuyamasın.
-- Kiralık saha yalnız kendi grubunu görsün. Hakediş / gelen fatura beklenen tutar için tüm kiralık satırı okumaya devam eder.
-- Yazma kurallarına dokunulmaz.
-- Canlıda my_rental_groups yoksa bu dosya onu da kurar. Tamamını yeniden Run edin.

alter table public.profiles add column if not exists rental_work_group text;
alter table public.profiles add column if not exists rental_work_groups text[] not null default '{}';

update public.profiles
set rental_work_groups = array[rental_work_group]
where rental_work_group is not null
  and rental_work_group <> ''
  and (rental_work_groups is null or rental_work_groups = '{}');

create or replace function public.my_rental_groups()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(p.rental_work_groups, '{}'),
    case when p.rental_work_group is not null then array[p.rental_work_group] else '{}'::text[] end
  )
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.my_rental_groups() from public, anon;
grant execute on function public.my_rental_groups() to authenticated;

-- 1) Gider, eski avans, ödeme planı: okuma menüye bağlı.
do $$
declare
  rec record;
  expr text;
begin
  for rec in
    select * from (values
      ('general_expenses', 'public.can_view_module(''general_expenses'')'),
      ('advances', 'public.can_view_module(''employees'') or public.can_view_module(''subcontractors'') or public.can_view_module(''sub_accounts'') or public.can_view_module(''payments'')'),
      ('payment_plans', 'public.can_view_module(''general_expenses'') or public.can_view_module(''income_report'') or public.can_view_module(''payments'')'),
      ('payment_plan_steps', 'public.can_view_module(''general_expenses'') or public.can_view_module(''income_report'') or public.can_view_module(''payments'')'),
      ('payment_plan_dues', 'public.can_view_module(''general_expenses'') or public.can_view_module(''income_report'') or public.can_view_module(''payments'')'),
      ('rental_settlement_tariffs', 'public.can_view_module(''rental_settlements'')')
    ) as t(tbl, using_sql)
  loop
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = rec.tbl
    ) then
      continue;
    end if;

    execute format('alter table public.%I enable row level security', rec.tbl);
    execute format('revoke all on table public.%I from anon, public', rec.tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', rec.tbl);

    execute format('drop policy if exists staff_select on public.%I', rec.tbl);
    execute format('drop policy if exists module_select on public.%I', rec.tbl);
    expr := rec.using_sql;
    execute format(
      'create policy module_select on public.%I for select to authenticated using (%s)',
      rec.tbl,
      expr
    );
  end loop;
end
$$;

-- 2) Kiralık mutabakat okuma: tek kural. Eski kurallar birbirinin üstüne binmesin.
drop policy if exists staff_select on public.rental_settlements;
drop policy if exists module_select on public.rental_settlements;
drop policy if exists incoming_expect_rental on public.rental_settlements;
drop policy if exists rental_select_scoped on public.rental_settlements;

create policy rental_select_scoped on public.rental_settlements
  for select to authenticated
  using (
    public.is_admin()
    or public.is_reporter()
    or public.can_view_module('subcontractors')
    or public.can_view_module('incoming_invoices')
    or (
      public.can_view_module('rental_settlements')
      and work_group is not null
      and work_group = any (public.my_rental_groups())
    )
  );

-- 3) Gelen fatura kendi menüsüyle de okunsun. Hakediş yetkisi yedek kalır.
drop policy if exists incoming_hakedis_select on public.incoming_hakedis;
create policy incoming_hakedis_select on public.incoming_hakedis
  for select to authenticated
  using (
    public.can_view_module('incoming_invoices')
    or public.can_view_module('subcontractors')
  );

drop policy if exists incoming_hakedis_write on public.incoming_hakedis;
create policy incoming_hakedis_write on public.incoming_hakedis
  for all to authenticated
  using (
    public.can_edit_module('incoming_invoices')
    or public.can_edit_module('subcontractors')
  )
  with check (
    public.can_edit_module('incoming_invoices')
    or public.can_edit_module('subcontractors')
  );
