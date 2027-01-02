-- "Anyone with the link" should mean that. Until now the public key could list every shared project.
-- The website asks these functions for one project or one portfolio, and gets only what the page shows.
-- Apply this first, then deploy the website that uses it, then apply 00013.

create function public.shared_project(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'made_for', p.made_for, 'date_completed', p.date_completed,
    'technique_notes', p.technique_notes, 'pattern_name', p.pattern_name,
    'pattern_designer', p.pattern_designer, 'pattern_source', p.pattern_source,
    'craft_types', (select jsonb_build_object('name', c.name) from public.craft_types c where c.id = p.craft_type_id),
    'project_photos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'storage_url', f.storage_url, 'is_cover', f.is_cover, 'sort_order', f.sort_order)), '[]')
      from public.project_photos f where f.project_id = p.id),
    'project_materials', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', pm.id, 'quantity_used', pm.quantity_used,
        'materials', jsonb_build_object(
          'id', m.id, 'material_type', m.material_type, 'brand', m.brand, 'name', m.name,
          'color_name', m.color_name, 'color_code', m.color_code, 'fiber_content', m.fiber_content,
          'yarn_weight', m.yarn_weight, 'needle_size_mm', m.needle_size_mm,
          'needle_size_us', m.needle_size_us, 'needle_type', m.needle_type))), '[]')
      from public.project_materials pm
      join public.materials m on m.id = pm.material_id and m.user_id = p.user_id
      where pm.project_id = p.id))
  from public.projects p where p.id = p_id and p.is_shareable
$$;

-- An account id only works while the account has no portfolio address: ids appear in photo links,
-- so otherwise one shared project would lead to the rest.
create function public.shared_portfolio(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', u.display_name,
    'projects', (
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'made_for', p.made_for,
        'craft_types', (select jsonb_build_object('name', c.name) from public.craft_types c where c.id = p.craft_type_id),
        'project_photos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', f.id, 'storage_url', f.storage_url, 'is_cover', f.is_cover, 'sort_order', f.sort_order)), '[]')
          from public.project_photos f where f.project_id = p.id)) order by p.created_at desc)
      from public.projects p where p.user_id = u.id and p.is_shareable))
  from public.users u
  where (u.portfolio_slug = p_slug or (u.portfolio_slug is null and u.id::text = lower(p_slug)))
    and exists (select 1 from public.projects p where p.user_id = u.id and p.is_shareable)
$$;

revoke execute on function public.shared_project(uuid), public.shared_portfolio(text) from public;
grant execute on function public.shared_project(uuid), public.shared_portfolio(text) to anon, authenticated, service_role;

-- Limits far above real use, so one account can't fill the database or make a page huge.
alter table public.projects add constraint projects_text_size check (
  coalesce(length(title), 0) + coalesce(length(made_for), 0) + coalesce(length(technique_notes), 0)
  + coalesce(length(pattern_name), 0) + coalesce(length(pattern_designer), 0) + coalesce(length(pattern_source), 0) <= 50000);
alter table public.materials add constraint materials_text_size check (
  coalesce(length(brand), 0) + coalesce(length(name), 0) + coalesce(length(color_name), 0) + coalesce(length(color_code), 0)
  + coalesce(length(dye_lot), 0) + coalesce(length(fiber_content), 0) + coalesce(length(needle_size_us), 0)
  + coalesce(length(collection), 0) + coalesce(length(notes), 0) <= 20000);
alter table public.project_materials add constraint project_materials_text_size check (
  coalesce(length(quantity_used), 0) + coalesce(length(usage_notes), 0) <= 20000);
alter table public.project_photos add constraint project_photos_url_size check (length(storage_url) <= 2000);
alter table public.users add constraint users_text_size check (
  coalesce(length(display_name), 0) + coalesce(length(avatar_url), 0) + coalesce(length(portfolio_slug), 0) <= 5000);

-- Past 500 events a day an account's events are dropped, without an error.
create function public.cap_app_events() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.app_events e
      where e.user_id = new.user_id and e.created_at > now() - interval '1 day') >= 500 then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function public.cap_app_events() from public, anon, authenticated;
create trigger cap_app_events before insert on public.app_events
  for each row execute function public.cap_app_events();

-- Label scans cost money: at most 500 a day across everyone (about $4), as well as 50 each.
create or replace function public.consume_scan(p_user_id uuid, p_daily_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  counted integer;
begin
  if (select coalesce(sum(s.scans), 0) from public.scan_usage s where s.day = current_date) >= 500 then
    return false;
  end if;
  insert into public.scan_usage as u (user_id, day, scans)
  values (p_user_id, current_date, 1)
  on conflict (user_id, day) do update set scans = u.scans + 1
    where u.scans < p_daily_limit
  returning u.scans into counted;
  return counted is not null;
end;
$$;
