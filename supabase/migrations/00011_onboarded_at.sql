-- When someone finished the welcome screens. Null means they still need to see them.
-- v1.0.0 never reads or writes this. Accounts it creates after this stay null; the new app treats
-- a null account that already has projects as finished, so nobody mid-journal is welcomed again.
alter table public.users add column if not exists onboarded_at timestamptz;
update public.users set onboarded_at = now() where onboarded_at is null;

-- Everything else on users stays as 00005 and 00008 left it. Visitors (anon) can't read this column.
grant update (onboarded_at) on public.users to authenticated;
