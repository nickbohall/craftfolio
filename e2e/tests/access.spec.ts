import type { Page } from '@playwright/test';
import { test, expect, control, sql } from '../fixtures';

// What one signed-in person, or a visitor, can do to someone else through the API directly.
async function account(page: Page, options: object = {}) {
  const a = await control<any>(page, 'user', options);
  const r = await page.request.post('/auth/v1/token?grant_type=password', { data: { email: a.email, password: a.password } });
  return { ...a, token: (await r.json()).access_token as string };
}
async function api(page: Page, token: string | null, method: string, path: string, data?: object, rows = true) {
  const r = await page.request.fetch(`/rest/v1/${path}`, {
    method, data, headers: { authorization: `Bearer ${token ?? 'local-anon-key'}`, 'content-type': 'application/json', prefer: rows ? 'return=representation' : 'return=minimal' },
  });
  const text = await r.text();
  return { status: r.status(), body: text ? JSON.parse(text) : null };
}

test('you cannot expose someone else’s material through your own public project', async ({ page }) => {
  const [a, b] = [await account(page, { projects: 1 }), await account(page, { projects: 1 })];
  const [project] = await sql(page, `select id from projects where user_id = '${a.id}'`);
  const [mine] = await sql(page, `select id from materials where user_id = '${a.id}' and brand = 'DMC'`);
  const [theirs] = await sql(page, `select id from materials where user_id = '${b.id}' and brand = 'DMC'`);
  await sql(page, `update projects set is_shareable = true where id = '${project.id}'`);

  expect((await api(page, a.token, 'POST', 'project_materials', { project_id: project.id, material_id: theirs.id }, false)).status).toBe(403);
  expect((await api(page, a.token, 'POST', 'project_materials', { project_id: project.id, material_id: mine.id }, false)).status).toBe(201);
  const shown = async () => (await api(page, null, 'POST', 'rpc/shared_project', { p_id: project.id })).body.project_materials.map((pm: any) => pm.materials.id);
  expect(await shown()).toContain(mine.id);

  // Even a bad link that already exists must not leak.
  await sql(page, `insert into project_materials (project_id, material_id) values ('${project.id}', '${theirs.id}')`);
  expect(await shown()).not.toContain(theirs.id);
});

test('custom crafts are private to whoever added them, and limited', async ({ page }) => {
  const [a, b] = [await account(page, { projects: 1 }), await account(page)];
  const add = (token: string, name: string, is_custom = true) => api(page, token, 'POST', 'craft_types?select=id,name', { name, is_custom });
  const made = await add(a.token, 'Lampwork');
  expect(made.status).toBe(201);
  expect((await add(b.token, 'Lampwork')).status).toBe(201);
  expect((await add(a.token, 'x'.repeat(101))).status).toBe(400);
  expect((await add(a.token, 'Official', false)).status).toBe(403);

  const find = (token: string) => api(page, token, 'GET', `craft_types?select=id&id=eq.${made.body[0].id}`);
  expect((await find(a.token)).body).toHaveLength(1);
  expect((await find(b.token)).body).toHaveLength(0);
  // A public project still shows its craft to visitors.
  await sql(page, `update projects set is_shareable = true, craft_type_id = '${made.body[0].id}' where user_id = '${a.id}'`);
  const [{ id }] = await sql(page, `select id from projects where user_id = '${a.id}'`);
  expect((await api(page, null, 'POST', 'rpc/shared_project', { p_id: id })).body.craft_types.name).toBe('Lampwork');
  expect((await api(page, b.token, 'GET', 'craft_types?select=name&name=eq.Knitting')).body).toHaveLength(1);
});

test('a link opens one shared project or portfolio, and nobody can list the rest', async ({ page }) => {
  const [a, b] = [await account(page, { projects: 2 }), await account(page, { projects: 1 })];
  const [open, hidden] = await sql(page, `select id from projects where user_id = '${a.id}' order by created_at`);
  await sql(page, `update projects set is_shareable = true, hours_logged = 12 where id = '${open.id}'`);
  const [{ slug }] = await sql(page, `select portfolio_slug as slug from public.users where id = '${a.id}'`);

  const project = async (id: string) => (await api(page, null, 'POST', 'rpc/shared_project', { p_id: id })).body;
  const shared = await project(open.id);
  expect(shared.project_photos.length).toBeGreaterThan(0);
  expect(Object.keys(shared)).not.toContain('user_id');
  expect(Object.keys(shared)).not.toContain('hours_logged');
  expect(await project(hidden.id)).toBeNull();

  const portfolio = async (p_slug: string) => (await api(page, null, 'POST', 'rpc/shared_portfolio', { p_slug })).body;
  expect((await portfolio(slug)).projects.map((p: any) => p.id)).toEqual([open.id]);
  expect(await portfolio(a.id)).toBeNull(); // the id is in every photo link

  for (const table of ['projects', 'project_photos', 'project_materials', 'materials', 'users', 'craft_types']) {
    expect((await api(page, null, 'GET', `${table}?select=id`)).status, `${table} as a visitor`).toBeGreaterThanOrEqual(400);
  }
  expect((await api(page, b.token, 'GET', `projects?select=id&user_id=eq.${a.id}`)).body).toHaveLength(0);
  expect((await api(page, b.token, 'GET', `project_photos?select=id&project_id=eq.${open.id}`)).body).toHaveLength(0);
  expect((await api(page, a.token, 'GET', 'projects?select=id')).body).toHaveLength(2);
});

test('one account cannot flood the database or the AI bill', async ({ page }) => {
  const a = await account(page, { projects: 1 });
  const notes = (length: number) => api(page, a.token, 'PATCH', `projects?user_id=eq.${a.id}`, { technique_notes: 'x'.repeat(length) }, false);
  expect((await notes(40_000)).status).toBe(204);
  expect((await notes(60_000)).status).toBe(400);

  const events = Array.from({ length: 600 }, () => ({ name: 'app_open', platform: 'ios' }));
  expect((await api(page, a.token, 'POST', 'app_events', events, false)).status).toBe(201);
  expect((await sql(page, `select count(*)::int as n from app_events where user_id = '${a.id}'`))[0].n).toBe(500);

  const scan = async () => (await sql(page, `select public.consume_scan('${a.id}', 50) as ok`))[0].ok;
  expect(await scan()).toBe(true);
  const others = await account(page);
  await sql(page, `insert into scan_usage (user_id, scans) values ('${others.id}', 500)`);
  expect(await scan()).toBe(false);
  await sql(page, `delete from scan_usage where user_id = '${others.id}'`);
});

test('a refund or a transfer takes Pro back, and only RevenueCat can say so', async ({ page }) => {
  const [a, b] = [await account(page, { paid: true }), await account(page)];
  const hook = async (event: object, secret?: string) => (await page.request.post('/functions/v1/sync-premium', {
    data: { event }, headers: secret ? { authorization: secret } : {},
  })).status();
  const paid = async (id: string) => (await sql(page, `select is_paid from public.users where id = '${id}'`))[0].is_paid;
  await sql(page, `update public.users set is_paid = true where id = '${b.id}'`); // paid once, no longer entitled

  const event = { type: 'TRANSFER', transferred_from: [b.id], transferred_to: [a.id] };
  expect(await hook(event)).toBe(401);
  expect(await hook(event, 'wrong')).toBe(401);
  expect(await paid(b.id)).toBe(true);
  expect(await hook({ ...event, transferred_to: [] }, 'fake-webhook-secret')).toBe(200);
  expect(await paid(b.id)).toBe(false);

  // The app's own call never downgrades.
  await sql(page, `update public.users set is_paid = true where id = '${b.id}'`);
  await page.request.post('/functions/v1/sync-premium', { data: {}, headers: { authorization: `Bearer ${b.token}` } });
  expect(await paid(b.id)).toBe(true);
});
