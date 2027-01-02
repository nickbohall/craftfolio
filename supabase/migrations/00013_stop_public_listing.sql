-- The website now uses shared_project and shared_portfolio (00012), so nobody else needs to read these tables.
-- Applying this before that website is live breaks every shared link.
drop policy "projects_public_read" on public.projects;
drop policy "photos_public_read" on public.project_photos;
drop policy "project_materials_public_read" on public.project_materials;
drop policy "materials_public_read" on public.materials;
drop policy "users_select_public" on public.users;
drop policy "craft_types_public_read" on public.craft_types;
revoke all on public.projects, public.project_photos, public.project_materials, public.materials,
  public.users, public.craft_types from anon;
