-- Supabase güvenlik uyarısı: public tabloda RLS kapalı + hassas kolon herkese açık.
-- SQL Editor'da bu dosyanın TAMAMINI bir kez Run edin.
-- Giriş yapmış portal (authenticated) durur. Proje adresini bilen anonim kişi okuyamaz / yazamaz.
-- service_role (sunucu anahtarı) RLS'yi aşar; onu tarayıcıya koymayın.

-- Açık kalan tablolar (Run sonrası bu liste boşalmalı):
-- select n.nspname, c.relname
-- from pg_class c
-- join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = false;

do $$
declare
  r record;
  policy_count int;
begin
  for r in
    select c.relname as tbl
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname not like 'pg_%'
  loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('revoke all on table public.%I from anon, public', r.tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', r.tbl);

    select count(*) into policy_count
    from pg_policies
    where schemaname = 'public' and tablename = r.tbl;

    if policy_count = 0 and r.tbl <> 'profiles' then
      execute format(
        'create policy staff_select on public.%I for select to authenticated using (public.is_staff())',
        r.tbl
      );
      execute format(
        'create policy admin_insert on public.%I for insert to authenticated with check (public.is_admin())',
        r.tbl
      );
      execute format(
        'create policy admin_update on public.%I for update to authenticated using (public.is_admin()) with check (public.is_admin())',
        r.tbl
      );
      execute format(
        'create policy admin_delete on public.%I for delete to authenticated using (public.is_admin())',
        r.tbl
      );
    end if;
  end loop;
end
$$;

-- anon / public rolüne yazılmış "herkese açık" politikayı kaldır.
do $$
declare
  p record;
begin
  for p in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and (
        'anon' = any (roles)
        or 'public' = any (roles)
      )
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end
$$;

alter default privileges in schema public revoke all on tables from anon, public;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id or public.is_admin());
