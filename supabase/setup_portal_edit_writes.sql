-- Personel hesabı, menüde "Görüp işler" verilen kaydı yazabilsin.
-- SQL Editor'da bu dosyanın TAMAMINI bir kez Run edin.
-- Kullanıcılar ekranı ve kasa açılışı yönetici de kalır.

create or replace function public.can_edit_module(mod text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and coalesce(is_active, true)
      and (
        role = 'admin'
        or (
          role = 'saha'
          and coalesce(portal_access ->> mod, '') = 'edit'
        )
      )
  );
$$;

revoke all on function public.can_edit_module(text) from public, anon;
grant execute on function public.can_edit_module(text) to authenticated;

create or replace function public.can_edit_invoice_row()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_edit_module('sales_customers')
    or public.can_edit_module('collections')
    or public.can_edit_module('customers')
    or public.can_edit_module('general_expenses')
    or public.can_edit_module('employees')
    or public.can_edit_module('credit_cards')
    or public.can_edit_module('payments')
    or public.can_edit_module('subcontractors')
    or public.can_edit_module('incoming_invoices')
    or public.can_edit_module('sub_accounts')
    or public.can_edit_module('profitability');
$$;

revoke all on function public.can_edit_invoice_row() from public, anon;
grant execute on function public.can_edit_invoice_row() to authenticated;

do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('customers', 'public.can_edit_module(''customers'')'),
      ('credit_cards', 'public.can_edit_module(''credit_cards'')'),
      ('invoices', 'public.can_edit_invoice_row()'),
      ('employees', 'public.can_edit_module(''employees'')'),
      ('employee_transactions', 'public.can_edit_module(''employees'')'),
      ('general_expenses', 'public.can_edit_module(''general_expenses'')'),
      ('advances', 'public.can_edit_module(''employees'') or public.can_edit_module(''subcontractors'') or public.can_edit_module(''sub_accounts'') or public.can_edit_module(''general_expenses'')'),
      ('advance_payments', 'public.can_edit_module(''subcontractors'') or public.can_edit_module(''sub_accounts'') or public.can_edit_module(''payments'') or public.can_edit_module(''employees'')'),
      ('advance_installments', 'public.can_edit_module(''subcontractors'') or public.can_edit_module(''sub_accounts'') or public.can_edit_module(''payments'')'),
      ('subcontractors', 'public.can_edit_module(''sub_ibans'') or public.can_edit_module(''subcontractors'') or public.can_edit_module(''sub_accounts'') or public.can_edit_module(''payments'')'),
      ('subcontractor_ledger', 'public.can_edit_module(''sub_accounts'')'),
      ('payment_batches', 'public.can_edit_module(''payments'')'),
      ('payment_plans', 'public.can_edit_module(''general_expenses'') or public.can_edit_module(''payments'')'),
      ('payment_plan_steps', 'public.can_edit_module(''general_expenses'') or public.can_edit_module(''payments'')'),
      ('payment_plan_dues', 'public.can_edit_module(''general_expenses'') or public.can_edit_module(''payments'')'),
      ('plate_rentals', 'public.can_edit_module(''plate_rentals'')'),
      ('vehicle_monthly_inputs', 'public.can_edit_module(''profitability'')'),
      ('rental_settlements', 'public.can_edit_module(''rental_settlements'')'),
      ('rental_settlement_tariffs', 'public.can_edit_module(''rental_settlements'')'),
      ('vehicles', 'public.can_edit_module(''fleet'')'),
      ('fleet_code_jobs', 'public.can_edit_module(''arac_filosu'')'),
      ('fleet_code_places', 'public.can_edit_module(''arac_filosu'')'),
      ('trip_filo_depots', 'public.can_edit_module(''trip_settlements'')'),
      ('trip_fleet_plates', 'public.can_edit_module(''trip_settlements'') or public.can_edit_module(''arac_filosu'')'),
      ('hal_firms', 'public.can_edit_module(''hal_saha'')'),
      ('hal_plates', 'public.can_edit_module(''hal_saha'')'),
      ('hal_handovers', 'public.can_edit_module(''hal_saha'') or public.can_edit_module(''collections'')')
    ) as t(tbl, expr)
  loop
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = rec.tbl
    ) then
      continue;
    end if;
    execute format('drop policy if exists admin_insert on public.%I', rec.tbl);
    execute format('drop policy if exists admin_update on public.%I', rec.tbl);
    execute format('drop policy if exists admin_delete on public.%I', rec.tbl);
    execute format('drop policy if exists module_insert on public.%I', rec.tbl);
    execute format('drop policy if exists module_update on public.%I', rec.tbl);
    execute format('drop policy if exists module_delete on public.%I', rec.tbl);
    execute format(
      'create policy module_insert on public.%I for insert to authenticated with check (%s)',
      rec.tbl, rec.expr
    );
    execute format(
      'create policy module_update on public.%I for update to authenticated using (%s) with check (%s)',
      rec.tbl, rec.expr, rec.expr
    );
    execute format(
      'create policy module_delete on public.%I for delete to authenticated using (%s)',
      rec.tbl, rec.expr
    );
  end loop;
end
$$;

drop policy if exists fleet_code_jobs_write on public.fleet_code_jobs;
drop policy if exists fleet_code_places_write on public.fleet_code_places;
drop policy if exists hal_firms_write on public.hal_firms;
drop policy if exists hal_plates_write on public.hal_plates;
drop policy if exists hal_entries_del on public.hal_entries;
drop policy if exists hal_handovers_ins on public.hal_handovers;
drop policy if exists hal_handovers_upd on public.hal_handovers;
drop policy if exists hal_handovers_del on public.hal_handovers;
drop policy if exists trip_settlements_del on public.trip_settlements;
drop policy if exists trip_filo_depots_write on public.trip_filo_depots;

create policy hal_entries_del on public.hal_entries
  for delete to authenticated
  using (public.can_edit_module('hal_saha'));

create policy trip_settlements_del on public.trip_settlements
  for delete to authenticated
  using (
    public.can_edit_module('trip_settlements')
    and (public.is_admin() or public.can_see_filo_depot(depot))
  );

create or replace function public.admin_save_portal_profile(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_rental_work_groups text[],
  p_rental_work_group text,
  p_filo_depots text[],
  p_portal_access jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Yalnız yönetici yetki kaydeder';
  end if;
  if p_role not in ('admin', 'reporter', 'saha') then
    raise exception 'Rol admin, rapor veya personel olmalı';
  end if;
  update public.profiles
  set full_name = nullif(btrim(coalesce(p_full_name, '')), ''),
      role = p_role,
      rental_work_groups = coalesce(p_rental_work_groups, '{}'),
      rental_work_group = nullif(btrim(coalesce(p_rental_work_group, '')), ''),
      filo_depots = coalesce(p_filo_depots, '{}'),
      portal_access = case when p_role = 'saha' then coalesce(p_portal_access, '{}'::jsonb) else '{}'::jsonb end
  where id = p_user_id;
  if not found then
    raise exception 'Kullanıcı profili yok';
  end if;
  return true;
end;
$$;

revoke all on function public.admin_save_portal_profile(uuid, text, text, text[], text, text[], jsonb) from public, anon;
grant execute on function public.admin_save_portal_profile(uuid, text, text, text[], text, text[], jsonb) to authenticated;

update public.profiles p
set portal_access = '{
  "sales_customers":"edit",
  "collections":"edit",
  "customers":"edit",
  "credit_cards":"edit",
  "general_expenses":"edit",
  "incoming_invoices":"edit",
  "subcontractors":"edit",
  "payments":"edit",
  "sub_accounts":"edit",
  "sub_ibans":"edit",
  "rental_settlements":"edit",
  "trip_settlements":"edit",
  "arac_filosu":"edit",
  "fleet":"edit",
  "plate_rentals":"edit",
  "profitability":"edit",
  "employees":"edit",
  "hal_saha":"edit",
  "dis_alim":"edit",
  "monthly_view":"view",
  "income_report":"view"
}'::jsonb,
    rental_work_groups = array['magazalar', 'bati_marmara_yemek', 'dogu_marmara_yemek'],
    rental_work_group = 'magazalar',
    filo_depots = array['omerli', 'konacik', 'pelitli', 'gross', 'izmir']
from auth.users u
where u.id = p.id
  and lower(u.email) = 'veri@tazeyol.com.tr';

select u.email, p.role, p.is_active, p.portal_access, p.rental_work_groups, p.filo_depots
from auth.users u
join public.profiles p on p.id = u.id
where lower(u.email) = 'veri@tazeyol.com.tr';
