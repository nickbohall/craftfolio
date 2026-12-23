-- Using a material in a project, changing the amount, and removing it all adjust the stash here, in one
-- transaction, so the count is right whatever the phone last loaded. Each can safely be repeated after a lost reply.

-- How much this use actually took out of the stash. Null on rows written by app v1.0.0.
alter table public.project_materials add column stash_deducted numeric;
-- The part of the amount that was used before the material was counted, so the stash never owed it.
-- Null while the material isn't counted.
alter table public.project_materials add column stash_exempt numeric;

-- v1.0.0 changes the amount and the stash itself but doesn't know this column, so what it says would be out of date.
-- Clearing it here marks the row as a v1.0.0 one again. (set_material_use sets the two in separate steps.)
create function public.forget_stash_deducted() returns trigger language plpgsql set search_path = '' as $$
begin
  new.stash_deducted := null;
  return new;
end $$;
create trigger forget_stash_deducted before update of quantity_used on public.project_materials
  for each row when (new.quantity_used is distinct from old.quantity_used) execute function public.forget_stash_deducted();

-- What a typed amount ("2", ".5", "150 grams", "200 yards") means in the material's stash unit; 0 if it can't be converted.
create function public.stash_amount(p_quantity text, m public.materials) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(round(case
    when m.quantity_in_stash is null or m.material_type in ('needle', 'hook') then 0
    when p_quantity ~* '^\s*(\d{1,9}(\.\d{0,9})?|\.\d{1,9})(\s*(skein|card|piece)s?)?\s*$' or (m.material_type <> 'yarn' and p_quantity ~* '^\s*(\d{1,9}(\.\d{0,9})?|\.\d{1,9})\s*yards?\s*$')
      then substring(p_quantity from '\d*\.?\d+')::numeric
    when m.material_type = 'yarn' and p_quantity ~* '^\s*(\d{1,9}(\.\d{0,9})?|\.\d{1,9})\s*grams?\s*$'
      then substring(p_quantity from '\d*\.?\d+')::numeric / nullif(m.weight_per_skein_grams, 0)
    when m.material_type = 'yarn' and p_quantity ~* '^\s*(\d{1,9}(\.\d{0,9})?|\.\d{1,9})\s*yards?\s*$'
      then substring(p_quantity from '\d*\.?\d+')::numeric / nullif(m.yardage_per_skein, 0)
    else 0 end, 2), 0)
$$;

-- Records the amount used (null clears it) and moves the difference in or out of the stash, never handing back more
-- than this use took. Saving the same amount again does nothing.
-- Returns the material's new stash count and status, and how much of the amount the stash couldn't cover.
create function public.set_material_use(p_link uuid, p_quantity text)
returns table (quantity_in_stash numeric, stash_status text, short numeric)
language plpgsql set search_path = '' as $$
declare
  link public.project_materials; m public.materials;
  old_amount numeric; before numeric; exempt numeric; wanted numeric := 0; taken numeric := 0; missing numeric := 0;
begin
  select * into link from public.project_materials where id = p_link for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  select * into m from public.materials where id = link.material_id for update;
  if link.quantity_used is distinct from p_quantity then
    old_amount := public.stash_amount(link.quantity_used, m);
    -- v1.0.0 didn't record what it took: assume the typed amount, unless the stash ran out and it may have been less.
    before := coalesce(link.stash_deducted, case when m.quantity_in_stash > 0 then old_amount else 0 end);
    if m.quantity_in_stash is not null and coalesce(m.material_type, '') not in ('needle', 'hook') then
      exempt := case when link.stash_deducted is null then old_amount - before else coalesce(link.stash_exempt, old_amount) end;
      -- What the stash couldn't cover back then isn't collected now: it may have been restocked and counted since.
      wanted := least(greatest(public.stash_amount(p_quantity, m) - exempt, 0), before + greatest(public.stash_amount(p_quantity, m) - old_amount, 0));
      taken := least(wanted, m.quantity_in_stash + before);
      missing := wanted - taken;
    end if;
    update public.project_materials set quantity_used = p_quantity where id = p_link;
    update public.project_materials set stash_deducted = taken, stash_exempt = exempt where id = p_link;
    if m.quantity_in_stash is not null and taken <> before then
      update public.materials mt set
        quantity_in_stash = round(mt.quantity_in_stash + before - taken, 2),
        stash_status = case
          when mt.quantity_in_stash + before - taken <= 0 then 'used_up'
          when mt.stash_status = 'used_up' then 'in_stash'
          else mt.stash_status end
        where mt.id = m.id;
    end if;
  end if;
  return query select mt.quantity_in_stash, mt.stash_status, missing from public.materials mt where mt.id = link.material_id;
end $$;

-- Adds a material to a project and takes the amount out of the stash. The phone picks the link's id, so trying again
-- after a lost reply finds the first one instead of adding a second.
create function public.use_material(p_project uuid, p_material uuid, p_quantity text default null, p_link uuid default gen_random_uuid()) returns uuid
language plpgsql set search_path = '' as $$
begin
  insert into public.project_materials (id, project_id, material_id, stash_deducted, stash_exempt) values (p_link, p_project, p_material, 0, 0) on conflict (id) do nothing;
  if found then perform public.set_material_use(p_link, p_quantity); end if;
  return p_link;
end $$;

-- Takes a material off a project, putting what it used back in the stash if asked. Does nothing if it is already gone.
create function public.remove_material_use(p_link uuid, p_return boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if p_return and exists (select 1 from public.project_materials where id = p_link) then
    perform public.set_material_use(p_link, null);
  end if;
  delete from public.project_materials where id = p_link;
end $$;

-- Deletes a project, putting everything it used back in the stash if asked. Row level security limits it to the owner.
create function public.delete_project(p_project uuid, p_return boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if p_return then
    perform public.set_material_use(pm.id, null) from public.project_materials pm
      join public.projects p on p.id = pm.project_id where p.id = p_project and p.user_id = auth.uid();
  end if;
  delete from public.projects where id = p_project;
end $$;

revoke execute on function public.stash_amount(text, public.materials), public.set_material_use(uuid, text),
  public.use_material(uuid, uuid, text, uuid), public.remove_material_use(uuid, boolean), public.delete_project(uuid, boolean) from public, anon;
grant execute on function public.stash_amount(text, public.materials), public.set_material_use(uuid, text),
  public.use_material(uuid, uuid, text, uuid), public.remove_material_use(uuid, boolean), public.delete_project(uuid, boolean) to authenticated;
