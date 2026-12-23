import { test, control, expect, sql } from '../fixtures';

// The database functions behind the stash, called the way the app calls them.
test('stash rules: retries, old-app rows, and amounts', async ({ page }) => {
  const a = await control(page, 'user', { projects: 1 }), other = await control(page, 'user', { projects: 1 });
  const token = async (who: typeof a) => (await (await page.request.post('/auth/v1/token?grant_type=password', { data: who })).json()).access_token;
  const [mine, theirs] = [await token(a), await token(other)];
  const rpc = async (name: string, data: object, as = mine) => {
    const r = await page.request.post(`/rest/v1/rpc/${name}`, { data, headers: { Authorization: `Bearer ${as}`, apikey: 'x' } });
    return { ok: r.ok(), body: await r.text() };
  };
  const [p] = await sql(page, `select id from projects where user_id = '${a.id}'`);
  const [m] = await sql(page, `select id from materials where user_id = '${a.id}' and brand = 'Cascade'`);
  await sql(page, `delete from project_materials where material_id = '${m.id}'`);
  const set = (columns: string) => sql(page, `update materials set ${columns} where id = '${m.id}'`);
  const stock = async () => Number((await sql(page, `select quantity_in_stash as q from materials where id = '${m.id}'`))[0].q);
  const link = () => sql(page, 'select gen_random_uuid() as id').then((r) => r[0].id as string);
  const use = (p_link: string, p_quantity: string | null, as = mine) => rpc('set_material_use', { p_link, p_quantity }, as);
  const add = (p_link: string, p_quantity: string | null, as = mine) => rpc('use_material', { p_project: p.id, p_material: m.id, p_quantity, p_link }, as);
  /** A row exactly as app v1.0.0 leaves it. */
  const old = async (quantity: string) => { const id = await link(); await sql(page, `insert into project_materials (id, project_id, material_id, quantity_used) values ('${id}', '${p.id}', '${m.id}', '${quantity}')`); return id; };

  // Repeating anything after a lost reply changes nothing more.
  await set('quantity_in_stash = 8');
  const one = await link();
  await add(one, '2'); await add(one, '2');
  expect(await stock()).toBe(6);
  await use(one, '2'); expect(await stock()).toBe(6);
  await use(one, '3'); await use(one, '3'); expect(await stock()).toBe(5);
  await rpc('remove_material_use', { p_link: one, p_return: true });
  expect((await rpc('remove_material_use', { p_link: one, p_return: true })).ok).toBe(true);
  expect(await stock()).toBe(8);

  // More than there is: only what was there comes back.
  const two = await link();
  expect((await add(two, '50')).ok).toBe(true);
  expect(await stock()).toBe(0);
  await use(two, '5'); expect(await stock()).toBe(3);
  expect(JSON.parse((await use(two, '10')).body)[0]).toMatchObject({ quantity_in_stash: 0, stash_status: 'used_up', short: 2 });
  await rpc('remove_material_use', { p_link: two, p_return: true }); expect(await stock()).toBe(8);

  // An old shortfall isn't taken out of a stash that was restocked and counted since.
  await set('quantity_in_stash = 3');
  const lacking = await link();
  await add(lacking, '10'); expect(await stock()).toBe(0);
  await set("quantity_in_stash = 5, stash_status = 'in_stash'");
  expect(JSON.parse((await use(lacking, '9')).body)[0]).toMatchObject({ quantity_in_stash: 5, short: 0 });
  await use(lacking, '10'); expect(await stock()).toBe(4);
  await use(lacking, '1'); expect(await stock()).toBe(7);
  await rpc('remove_material_use', { p_link: lacking, p_return: false });

  // Grams used before the weight was known were already gone when the rest was counted.
  await set('quantity_in_stash = 3, weight_per_skein_grams = null');
  const weighed = await link();
  await add(weighed, '150 grams'); expect(await stock()).toBe(3);
  await set('weight_per_skein_grams = 100');
  await use(weighed, '160 grams'); expect(await stock()).toBe(2.9);
  await rpc('remove_material_use', { p_link: weighed, p_return: false });

  // Used before it was counted: only changes count.
  await set('quantity_in_stash = null');
  const three = await link();
  await add(three, '2');
  await set('quantity_in_stash = 5');
  await use(three, '2'); expect(await stock()).toBe(5);
  await use(three, '3'); expect(await stock()).toBe(4);
  await use(three, '2'); expect(await stock()).toBe(5);
  await use(three, '1'); expect(await stock()).toBe(5);
  await rpc('remove_material_use', { p_link: three, p_return: false });

  // Rows from v1.0.0, which took from the stash without recording it.
  const half = await old('.5'); // it left 5
  await use(half, '1'); expect(await stock()).toBe(4.5);
  await use(half, null); expect(await stock()).toBe(5.5);
  await set("quantity_in_stash = 0, stash_status = 'used_up'");
  const over = await old('50');
  await use(over, '5'); expect(await stock()).toBe(0);

  // Used on both versions: the new app takes 2, then v1.0.0 changes it to 4 and takes 2 more itself.
  await set("quantity_in_stash = 5, stash_status = 'in_stash'");
  const both = await link();
  await add(both, '2');
  await sql(page, `update project_materials set quantity_used = '4' where id = '${both}'`);
  await set('quantity_in_stash = 1');
  await rpc('remove_material_use', { p_link: both, p_return: true });
  expect(await stock()).toBe(5);

  // Other people can't touch any of it.
  const mineToo = await link();
  await add(mineToo, '1');
  expect((await use(mineToo, '0', theirs)).ok).toBe(false);
  await add(await link(), '1', theirs);
  await rpc('delete_project', { p_project: p.id, p_return: true }, theirs);
  expect(await stock()).toBe(4);
  expect(await sql(page, `select 1 from projects where id = '${p.id}'`)).toHaveLength(1);

  // Deleting the project can put it all back, once.
  await rpc('delete_project', { p_project: p.id, p_return: true });
  expect((await rpc('delete_project', { p_project: p.id, p_return: true })).ok).toBe(true);
  expect(await stock()).toBe(5);
  expect(await sql(page, `select 1 from projects where id = '${p.id}'`)).toHaveLength(0);
});
