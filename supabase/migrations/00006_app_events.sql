-- First-party product analytics: which screens and actions people reach. No content, no device IDs.
-- Write-only for clients; read it from the SQL editor.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  name text not null check (name in (
    'app_open', 'upgrade_viewed', 'purchase_started', 'purchase_completed',
    'label_scanned', 'project_shared', 'portfolio_shared'
  )),
  platform text check (platform in ('ios', 'android', 'web')),
  app_version text check (length(app_version) <= 20),
  created_at timestamptz not null default now()
);
create index if not exists idx_app_events_name_created on public.app_events (name, created_at);
create index if not exists idx_app_events_user on public.app_events (user_id);
alter table public.app_events enable row level security;
revoke all on public.app_events from anon, authenticated;
grant insert (name, platform, app_version) on public.app_events to authenticated;
grant all on public.app_events to service_role;
create policy "app_events_insert_own" on public.app_events
  for insert to authenticated with check (auth.uid() = user_id);
