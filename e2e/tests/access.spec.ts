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
  expect((await api(page, null, 'GET', `materials?select=id&id=eq.${mine.id}`)).body).toHaveLength(1);

  // Even a bad link that already exists must not leak.
  await sql(page, `insert into project_materials (project_id, material_id) values ('${project.id}', '${theirs.id}')`);
  expect((await api(page, null, 'GET', `materials?select=id&id=eq.${theirs.id}`)).body).toHaveLength(0);
});

test('custom crafts are private to whoever added them, and limited', async ({ page }) => {
  const [a, b] = [await account(page, { projects: 1 }), await account(page)];
  const add = (token: string, name: string, is_custom = true) => api(page, token, 'POST', 'craft_types?select=id,name', { name, is_custom });
  const made = await add(a.token, 'Lampwork');
  expect(made.status).toBe(201);
  expect((await add(b.token, 'Lampwork')).status).toBe(201);
  expect((await add(a.token, 'x'.repeat(101))).status).toBe(400);
  expect((await add(a.token, 'Official', false)).status).toBe(403);

  const find = (token: string | null) => api(page, token, 'GET', `craft_types?select=id&id=eq.${made.body[0].id}`);
  expect((await find(a.token)).body).toHaveLength(1);
  expect((await find(b.token)).body).toHaveLength(0);
  expect((await find(null)).body).toHaveLength(0);
  // A public project still shows its craft to visitors.
  await sql(page, `update projects set is_shareable = true, craft_type_id = '${made.body[0].id}' where user_id = '${a.id}'`);
  expect((await find(null)).body).toHaveLength(1);
  expect((await api(page, b.token, 'GET', 'craft_types?select=name&name=eq.Knitting')).body).toHaveLength(1);
});
