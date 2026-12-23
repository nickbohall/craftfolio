-- 1. A project may only link its owner's materials, and a public project only reveals its owner's.
drop policy "project_materials_owner" on public.project_materials;
create policy "project_materials_owner" on public.project_materials for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.materials m where m.id = material_id and m.user_id = (select auth.uid()))
  );

drop policy "materials_public_read" on public.materials;
create policy "materials_public_read" on public.materials for select to anon using (exists (
  select 1 from public.project_materials pm join public.projects p on p.id = pm.project_id
  where pm.material_id = materials.id and p.is_shareable and p.user_id = materials.user_id
));

-- 2. Custom crafts belong to whoever typed them, instead of appearing in everyone's list.
--    Rows that already exist keep created_by null and stay visible to all.
alter table public.craft_types add column created_by uuid references public.users(id) on delete cascade;
alter table public.craft_types alter column created_by set default auth.uid();
alter table public.craft_types drop constraint craft_types_name_key;
alter table public.craft_types add constraint craft_types_name_owner_key unique nulls not distinct (name, created_by);
alter table public.craft_types add constraint craft_types_name_ok
  check (char_length(btrim(name)) between 1 and 100 and name !~ '[[:cntrl:]]') not valid;

revoke insert, update, delete on public.craft_types from anon, authenticated;
grant insert (name, is_custom) on public.craft_types to authenticated;

drop policy "craft_types_select" on public.craft_types;
create policy "craft_types_select" on public.craft_types for select to authenticated
  using (created_by is null or created_by = (select auth.uid()));
create policy "craft_types_public_read" on public.craft_types for select to anon using (
  created_by is null
  or exists (select 1 from public.projects p where p.craft_type_id = craft_types.id and p.is_shareable)
);
drop policy "craft_types_insert" on public.craft_types;
create policy "craft_types_insert" on public.craft_types for insert to authenticated
  with check (created_by = (select auth.uid()) and is_custom);
