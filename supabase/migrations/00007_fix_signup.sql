-- Email signup in v1.0.0 always showed an error: this trigger creates the profile row, then the
-- app inserts the same row again (as anon, because email confirmation is on) and fails.

-- 1. The trigger now fills in the name and a portfolio slug itself.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_name text := left(nullif(trim(coalesce(
    new.raw_user_meta_data ->> 'display_name',
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name')), ''), 80);
  slug_base text := trim(both '-' from
    regexp_replace(lower(coalesce(chosen_name, 'crafter')), '[^a-z0-9]+', '-', 'g'));
begin
  insert into public.users (id, email, display_name, portfolio_slug, created_at)
  values (
    new.id,
    coalesce(new.email, ''),
    chosen_name,
    coalesce(nullif(slug_base, ''), 'crafter') || '-' || left(replace(new.id::text, '-', ''), 8),
    now()
  );
  return new;
end;
$$;

-- 2. The app's repeat insert becomes a no-op instead of an error. It never changes the existing
--    row; inserting a row that doesn't exist yet still has to pass row-level security.
create or replace function public.skip_existing_user_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.users where id = new.id) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists skip_existing_user_insert on public.users;
create trigger skip_existing_user_insert
  before insert on public.users
  for each row execute function public.skip_existing_user_insert();
grant insert (id, email, display_name, portfolio_slug) on public.users to anon;

-- 3. Accounts created through the old trigger never got a slug, so their portfolio link was broken.
update public.users
set portfolio_slug = 'crafter-' || left(replace(id::text, '-', ''), 8)
where portfolio_slug is null;
