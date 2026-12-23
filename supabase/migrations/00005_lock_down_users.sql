-- Lock down public.users. Compatible with the v1.0.0 app already on the App Store, which only
-- writes id/email/display_name/portfolio_slug and ignores the result of its is_paid update.

-- 1. Clients can no longer set is_paid. Only the service role (edge functions) can.
revoke insert, update on public.users from anon, authenticated;
grant insert (id, email, display_name, avatar_url, portfolio_slug) on public.users to authenticated;
grant update (display_name, avatar_url, portfolio_slug) on public.users to authenticated;

-- 2. Public portfolio lookups (made by the website as anon) no longer expose email or is_paid.
--    Signed-in users only ever see their own row.
revoke select on public.users from anon;
grant select (id, display_name, avatar_url, portfolio_slug) on public.users to anon;
drop policy if exists "users_select_public" on public.users;
create policy "users_select_public" on public.users
  for select to anon using (portfolio_slug is not null);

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
