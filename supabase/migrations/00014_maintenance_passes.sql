-- One-time passes for maintenance functions, so running one never needs the service role key.
-- Made in the SQL editor: insert into public.maintenance_passes default values returning id;
create table public.maintenance_passes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.maintenance_passes enable row level security;
revoke all on public.maintenance_passes from public, anon, authenticated;
grant select, delete on public.maintenance_passes to service_role;
