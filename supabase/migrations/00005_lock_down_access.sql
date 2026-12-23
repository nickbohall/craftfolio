-- Lock down public.users. Compatible with the v1.0.0 app already on the App Store, which only
-- writes id/email/display_name/portfolio_slug and ignores the result of its is_paid update.

-- 1. Clients may only write their own profile fields. is_paid stays writable until 00008.
revoke all on public.users from anon, authenticated;
grant select on public.users to authenticated;
grant insert (id, email, display_name, avatar_url, portfolio_slug) on public.users to authenticated;
grant update (display_name, avatar_url, portfolio_slug, is_paid) on public.users to authenticated;

-- 2. Public portfolio lookups (made by the website as anon) no longer expose email or is_paid.
--    Only people who have shared a project are visible. Signed-in users only see their own row.
grant select (id, display_name, avatar_url, portfolio_slug) on public.users to anon;
drop policy if exists "users_select_public" on public.users;
create policy "users_select_public" on public.users
  for select to anon using (
    portfolio_slug is not null
    and exists (select 1 from public.projects p where p.user_id = users.id and p.is_shareable)
  );

-- 3. Daily cap on AI label scans, counted server-side.
create table if not exists public.scan_usage (
  user_id uuid not null references public.users(id) on delete cascade,
  day date not null default current_date,
  scans integer not null default 0,
  primary key (user_id, day)
);
alter table public.scan_usage enable row level security;
revoke all on public.scan_usage from anon, authenticated;
grant all on public.scan_usage to service_role;

-- Atomically counts one scan. Returns false, without counting, once the cap is reached.
create or replace function public.consume_scan(p_user_id uuid, p_daily_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  counted integer;
begin
  insert into public.scan_usage as u (user_id, day, scans)
  values (p_user_id, current_date, 1)
  on conflict (user_id, day) do update set scans = u.scans + 1
    where u.scans < p_daily_limit
  returning u.scans into counted;
  return counted is not null;
end;
$$;
revoke execute on function public.consume_scan(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_scan(uuid, integer) to service_role;

-- 4. Photo files: only uploads were allowed, so removing a photo in the app silently left the
--    file behind. Let people see and delete files in their own folder.
create policy "photos_select_own_files" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos_delete_own_files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 5. Shared project pages list materials, but visitors had no read access to them. Expose only
--    the columns the page shows, and only for materials used in a shared project.
revoke all on public.materials from anon;
grant select (id, material_type, brand, name, color_name, color_code, fiber_content, yarn_weight,
  needle_size_mm, needle_size_us, needle_type) on public.materials to anon;
create policy "materials_public_read" on public.materials
  for select to anon using (
    exists (
      select 1
      from public.project_materials pm
      join public.projects p on p.id = pm.project_id
      where pm.material_id = materials.id and p.is_shareable
    )
  );
