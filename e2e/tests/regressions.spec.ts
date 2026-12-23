import type { Page } from '@playwright/test';
import { test, start, expect, sql, control } from '../fixtures';

// Things testers broke once, each checked the way it broke.
const REST = '**/rest/v1/';
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name: typeof name === 'string' ? new RegExp(`^\\W*${name}$`) : name }).filter({ visible: true }).last();
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true }).last();
const native = (page: Page, title: string) => page.locator(`[data-testid^=native-][aria-label="${title}"]`);
const answer = (page: Page, title: string, choice: string) => native(page, title).getByRole('button', { name: choice, exact: true }).click();
const slow = (page: Page, path: string | RegExp, method: string, ms: number) => page.route(path, async (r) => {
  if (r.request().method() === method) await new Promise((f) => setTimeout(f, ms));
  await r.fallback();
});
const addProject = (page: Page, userId: string, columns: string, values: string) => sql(page, `insert into projects (user_id, ${columns}) values ('${userId}', ${values})`);

async function toDetails(page: Page, photos = 0) {
  await button(page, /Add your first project|Add project/).click();
  if (photos) {
    await page.evaluate((count) => { (window as any).__picker = { count }; }, photos);
    await button(page, 'Choose from library').click();
    await button(page, 'Next').click();
  } else await button(page, 'No photos yet').click();
  await expect(page.getByRole('heading', { name: 'About this project' })).toBeVisible();
}

test('a photo that won’t upload can be left out, keeping what was typed', async ({ page }) => {
  const a = await start(page);
  await toDetails(page, 2);
  await field(page, 'Title').fill('Hat');
  let bad = '';
  await page.route('**/storage/v1/object/project-photos/**', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    bad ||= r.request().url();
    return r.request().url() === bad ? r.fulfill({ status: 413, json: { statusCode: '413', error: 'Payload too large', message: 'too large' } }) : r.fallback();
  });
  await button(page, 'Save project').click();
  await answer(page, '1 of 2 photos didn’t upload', 'Save without them');
  await expect(button(page, 'See it in my journal')).toBeVisible();
  expect(await sql(page, `select title, is_cover from projects p join project_photos on project_id = p.id where user_id = '${a.id}'`)).toEqual([{ title: 'Hat', is_cover: true }]);
});

test('a slow new craft doesn’t replace the one picked after it', async ({ page }) => {
  await start(page);
  await toDetails(page);
  await slow(page, `${REST}craft_types*`, 'POST', 1000);
  await button(page, /^Craft: /).click();
  await field(page, 'Not in the list? Add your own').fill('Felt birds');
  await button(page, 'Add').click();
  const added = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('craft_types'));
  await button(page, 'Knitting').click();
  await added;
  await page.waitForTimeout(300);
  await expect(button(page, 'Craft: Knitting')).toBeVisible();
});

test('a name can be respelled, and a new project is never hidden by an old filter', async ({ page }) => {
  const a = await start(page);
  await addProject(page, a.id, 'title, made_for', `'One', 'mom'`);
  await page.reload();
  await page.getByText('One', { exact: true }).click();
  await button(page, 'Edit project').click();
  await field(page, 'Made for').fill('Mom');
  await button(page, 'Save').click();
  await expect(button(page, 'Made for Mom')).toBeVisible();
  await button(page, 'Back').click();
  await button(page, /Made for/).click();
  await button(page, 'Mom \\(1\\)').click();
  await expect(button(page, /For Mom/)).toBeVisible();
  await toDetails(page);
  await field(page, 'Title').fill('Scarf');
  await field(page, 'Made for').fill('Dad');
  await button(page, 'Save project').click();
  await button(page, 'See it in my journal').click();
  await expect(page.getByText('Scarf', { exact: true }).filter({ visible: true })).toBeVisible();
});

test('reopening a project takes its finish date off, unless they change their mind', async ({ page }) => {
  const a = await start(page);
  await addProject(page, a.id, 'title, status, date_completed', `'One', 'completed', '2024-01-05'`);
  await page.reload();
  await page.getByText('One', { exact: true }).click();
  await button(page, 'Edit project').click();
  await button(page, 'In progress').click();
  await button(page, 'Finished').click();
  await expect(button(page, /Finished: January 5, 2024|Finished: Jan 5, 2024/)).toBeVisible();
  await button(page, 'In progress').click();
  await button(page, 'Save').click();
  await expect(button(page, 'Delete project')).toBeVisible();
  expect((await sql(page, `select status, date_completed from projects where user_id = '${a.id}'`))[0]).toEqual({ status: 'in_progress', date_completed: null });
});

test('photos that don’t load say so', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  await sql(page, `update project_photos set storage_url = 'http://localhost:1/none.jpg' where project_id in (select id from projects where user_id = '${a.id}')`);
  await page.reload();
  await page.getByText('Granny square blanket').click();
  await page.getByLabel(/photo 1 of/).first().click();
  await expect(page.getByText(/This photo didn’t load/).first()).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Edit photos').click();
  await expect(page.getByText('Didn’t load').first()).toBeVisible();
});

test('a half-saved material picked from the saved ones stays on the project, and a discarded one goes', async ({ page }) => {
  const a = await start(page);
  await addProject(page, a.id, 'title', `'One'`);
  await page.reload();
  await page.getByText('One', { exact: true }).click();
  const onProject = () => sql(page, `select m.brand, pm.quantity_used as used from project_materials pm join materials m on m.id = pm.material_id where m.user_id = '${a.id}'`);
  const fill = async (brand: string) => {
    await button(page, 'Add what you used').click();
    await button(page, 'Yarn').click();
    await field(page, 'Brand').fill(brand);
    await field(page, 'How much did you use?').fill('2');
  };
  // The material saves but its use doesn't. Opening the saved ones clears the half and keeps the form.
  await fill('Blip');
  let cut = true;
  await page.route(/rpc\/use_material/, (r) => (cut ? r.abort() : r.fallback()));
  await button(page, 'Add to project').click();
  await expect(page.getByText(/Couldn’t save/)).toBeVisible();
  cut = false;
  await button(page, 'Choose one I’ve saved').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await sql(page, `select 1 from materials where user_id = '${a.id}'`)).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Add to project').click();
  await expect(page.getByText(/^Used 2 skeins/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await onProject()).toEqual([{ brand: 'Blip', used: '2 skeins' }]);

  // Saved, but the reply is lost and they give up: it doesn't linger on the project page.
  await fill('Gone');
  let lost = false;
  await page.route(/rpc\/use_material/, async (r) => { if (lost) return r.fallback(); lost = true; await r.fetch(); await r.abort(); });
  await slow(page, /rest\/v1\/materials/, 'DELETE', 500);
  await button(page, 'Add to project').click();
  await expect(page.getByText(/Couldn’t save/)).toBeVisible();
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Discard');
  await expect.poll(onProject).toEqual([{ brand: 'Blip', used: '2 skeins' }]);
  await page.waitForTimeout(700);
  await expect(page.getByText('Gone', { exact: true })).toHaveCount(0);
});

test('giving up on a password reset doesn’t get in the way of signing in', async ({ page }) => {
  const a = await control(page, 'user', { projects: 1 });
  await page.goto('/');
  await button(page, 'Forgot password\\?').click();
  await page.getByPlaceholder('Your email address').filter({ visible: true }).last().fill(a.email);
  await button(page, 'Email me a code').click();
  await page.getByPlaceholder('6-digit code').fill((await control(page, 'recovery-code', { email: a.email })).code);
  await page.getByPlaceholder('At least 8 characters').fill(a.password); // the one they already have: refused
  await slow(page, /auth\/v1\/verify/, 'POST', 600);
  await slow(page, /auth\/v1\/logout/, 'POST', 1500);
  await button(page, 'Save new password').click();
  await button(page, 'Back').click(); // too early: the code is still being checked
  await expect(page.getByText('Choose a new password')).toBeVisible();
  await expect(page.getByText(/already your password/)).toBeVisible();
  await button(page, 'Back').click();
  await button(page, 'Back').click();
  await page.getByPlaceholder('Your email address').filter({ visible: true }).last().fill(a.email);
  await page.getByPlaceholder('Your password').filter({ visible: true }).last().fill(a.password);
  await button(page, 'Sign in').click();
  await expect(page.getByText('Granny square blanket')).toBeVisible();
});
