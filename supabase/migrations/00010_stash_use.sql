-- Using a material in a project, changing the amount, and removing it all adjust the stash here, in one
-- transaction, so the count is right whatever the phone last loaded.

-- How much this use actually took out of the stash. Null on rows written by app v1.0.0.
alter table public.project_materials add column stash_deducted numeric;

-- What a typed amount ("2", "150 grams", "200 yards") means in the material's stash unit; 0 if it can't be converted.
create function public.stash_amount(p_quantity text, m public.materials) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(round(case
    when m.quantity_in_stash is null or m.material_type in ('needle', 'hook') then 0
    when p_quantity ~ '^\s*\d{1,9}(\.\d{1,9})?\s*$' then trim(p_quantity)::numeric
    when m.material_type = 'yarn' and p_quantity ~* '^\s*\d{1,9}(\.\d{1,9})?\s*grams?\s*$'
      then substring(p_quantity from '\d+(?:\.\d+)?')::numeric / nullif(m.weight_per_skein_grams, 0)
    when m.material_type = 'yarn' and p_quantity ~* '^\s*\d{1,9}(\.\d{1,9})?\s*yards?\s*$'
      then substring(p_quantity from '\d+(?:\.\d+)?')::numeric / nullif(m.yardage_per_skein, 0)
    else 0 end, 2), 0)
$$;

-- Records the amount used (null clears it) and moves the difference in or out of the stash.
-- Returns the material's new stash count and status.
create function public.set_material_use(p_link uuid, p_quantity text)
returns table (quantity_in_stash numeric, stash_status text)
language plpgsql set search_path = '' as $$
declare
  link public.project_materials; m public.materials; before numeric; take numeric; stock numeric;
begin
  select * into link from public.project_materials where id = p_link for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  select * into m from public.materials where id = link.material_id for update;
  if m.quantity_in_stash is null or m.material_type in ('needle', 'hook') then
    update public.project_materials set quantity_used = p_quantity, stash_deducted = 0 where id = p_link;
  else
    before := coalesce(link.stash_deducted, public.stash_amount(link.quantity_used, m));
    stock := round(m.quantity_in_stash + before, 2);
    take := least(public.stash_amount(p_quantity, m), stock);
    update public.project_materials set quantity_used = p_quantity, stash_deducted = take where id = p_link;
    update public.materials mt set
      quantity_in_stash = stock - take,
      stash_status = case
        when stock - take = 0 and take > 0 then 'used_up'
        when stock - take > 0 and mt.stash_status = 'used_up' then 'in_stash'
        else mt.stash_status end
      where mt.id = m.id;
  end if;
  return query select mt.quantity_in_stash, mt.stash_status from public.materials mt where mt.id = link.material_id;
end $$;

-- Adds a material to a project and takes the amount out of the stash.
create function public.use_material(p_project uuid, p_material uuid, p_quantity text default null) returns uuid
language plpgsql set search_path = '' as $$
declare link uuid;
begin
  insert into public.project_materials (project_id, material_id, stash_deducted) values (p_project, p_material, 0) returning id into link;
  perform public.set_material_use(link, p_quantity);
  return link;
end $$;

-- Takes a material off a project, putting what it used back in the stash if asked.
create function public.remove_material_use(p_link uuid, p_return boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if p_return then perform public.set_material_use(p_link, null); end if;
  delete from public.project_materials where id = p_link;
end $$;

revoke execute on function public.stash_amount(text, public.materials), public.set_material_use(uuid, text),
  public.use_material(uuid, uuid, text), public.remove_material_use(uuid, boolean) from public, anon;
grant execute on function public.stash_amount(text, public.materials), public.set_material_use(uuid, text),
  public.use_material(uuid, uuid, text), public.remove_material_use(uuid, boolean) to authenticated;
