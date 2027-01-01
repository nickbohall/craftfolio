import type { Page, Route } from '@playwright/test';
import { test, start, expect, sql, control } from '../fixtures';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).last();
const dialog = (page: Page) => page.locator('[data-testid^=native-]');
const answer = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).click();
const input = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true }).last();
const fill = (page: Page, label: string, value: string) => input(page, label).fill(value);

/** An account with two projects and the given materials (SQL values for: type, brand, color, code, amount, unit, favorite). */
async function setup(page: Page, rows: string[] = [], options = {}) {
  const a = await start(page, options);
  await sql(page, `insert into projects (user_id, title) values ('${a.id}', 'ProjA'), ('${a.id}', 'ProjB')`);
  for (const row of rows) {
    await sql(page, `insert into materials (user_id, material_type, brand, color_name, color_code, quantity_in_stash, stash_unit, is_favorited, weight_per_skein_grams) values ('${a.id}', ${row}, 100)`);
  }
  await page.reload();
  await expect(page.getByText('ProjA')).toBeVisible();
  const all = () => sql(page, `select * from materials where user_id = '${a.id}' order by created_at`);
  const links = () => sql(page, `select pm.* from project_materials pm join projects p on p.id = pm.project_id where p.user_id = '${a.id}'`);
  const stock = async () => (await all()).map((m) => (m.quantity_in_stash == null ? 'none' : `${Number(m.quantity_in_stash)} ${m.stash_unit} ${m.stash_status}`)).join('; ');
  return { ...a, all, links, stock };
}
const YARN = `'yarn', 'Malabrigo', 'Teal', '412', 8, 'skeins', false`;
const FLOSS = `'thread/floss', 'DMC', 'Christmas Red', '321', 4, 'cards', false`;
const KONA = `'fabric', 'Kona', 'Flax', null, 2, 'yards', false`;
const openStash = (page: Page) => page.getByRole('tab', { name: /stash/i }).click();
const openAdd = async (page: Page) => { await openStash(page); await button(page, 'Add to stash').click(); await expect(page.getByText('What is it?')).toBeVisible(); };
const openProject = async (page: Page) => { await page.getByText('ProjA').click(); await button(page, 'Add what you used').click(); await expect(page.getByText('What is it?')).toBeVisible(); };
/** Makes matching requests fail, as if offline. Returns a function that brings them back. */
async function breakRequests(page: Page, path: RegExp, methods: string[]) {
  await page.route(path, (route) => (methods.includes(route.request().method()) ? route.fulfill({ status: 500, json: { message: 'broken' } }) : route.fallback()));
  return () => page.unroute(path);
}
const MATERIALS = /\/rest\/v1\/materials/;
const USE = /rpc\/use_material/;
/** The server does the work once, but the phone never hears back. */
async function loseReply(page: Page, path: RegExp, methods: string[]) {
  let done = false;
  await page.route(path, async (route: Route) => {
    if (done || !methods.includes(route.request().method())) return route.fallback();
    done = true;
    await route.fetch();
    await route.abort();
  });
}
const choose = async (page: Page) => { await button(page, 'Choose one I’ve saved').click(); await expect(page.getByLabel('Search materials').filter({ visible: true }).last()).toBeVisible(); };
const backOnProject = (page: Page) => expect(page.getByRole('button', { name: 'Add to project' }).filter({ visible: true })).toHaveCount(0);

test('editing leaves the stash alone unless it was edited', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await openStash(page);
  await button(page, /^Malabrigo/).click();
  await expect(input(page, 'How much do you have?')).toHaveValue('8');
  await sql(page, `update materials set quantity_in_stash = 6 where user_id = '${a.id}'`); // changed elsewhere meanwhile
  await fill(page, 'Color', 'Deep teal');
  await button(page, 'Save changes').click();
  await expect(button(page, /^Malabrigo, Deep teal, 412, 6 skeins$/)).toBeVisible();
  expect(await a.stock()).toBe('6 skeins in_stash');

  const edit = async (change: () => Promise<void>, expected: string) => {
    await button(page, /^Malabrigo/).click();
    await change();
    await button(page, 'Save changes').click();
    await expect.poll(a.stock).toBe(expected);
    await expect(page.getByText('Edit material')).toBeHidden();
  };
  await edit(() => fill(page, 'How much do you have?', '2,5'), '2.5 skeins in_stash');
  await edit(() => button(page, 'Reserved').click(), '2.5 skeins reserved');
  await expect(page.getByText('Reserved')).toBeVisible();
  await edit(() => button(page, 'Used up').click(), '0 skeins used_up');
  await button(page, 'Show used up').click();
  await edit(() => fill(page, 'How much do you have?', '3'), '3 skeins in_stash');
  await button(page, /^Malabrigo/).click();
  await button(page, 'Remove from stash').click();
  await expect(dialog(page)).toContainText('We’ll stop counting Malabrigo, Deep teal, 412.');
  await answer(page, 'Remove');
  await expect(page.getByText('Edit material')).toBeHidden();
  expect(await a.stock()).toBe('none');
  await expect(page.getByText('What’s in your stash?')).toBeVisible();
});

test('a failed load offers another try, never an empty form', async ({ page }) => {
  await setup(page, [YARN]);
  await openStash(page);
  const row = button(page, /^Malabrigo/);
  await expect(row).toBeVisible();
  const restore = await breakRequests(page, MATERIALS, ['GET']);
  await row.click();
  await expect(page.getByText('Couldn’t load this material')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Save changes')).toHaveCount(0);
  await restore();
  await button(page, 'Try again').click();
  await expect(input(page, 'Brand')).toHaveValue('Malabrigo');
});

test('amounts: odd numbers get a field error, commas work', async ({ page }) => {
  const a = await setup(page);
  await openAdd(page);
  await button(page, 'Yarn').click();
  await fill(page, 'Brand', 'Cascade');
  for (const [value, message] of [['', 'Enter how much you have.'], ['abc', 'Enter a number, like 2 or 2.5.'], ['-5', 'Enter a number, like 2 or 2.5.'], ['9'.repeat(30), 'Enter a number, like 2 or 2.5.']]) {
    await fill(page, 'How much do you have?', value);
    await button(page, 'Add to stash').click();
    await expect(page.getByText(message)).toBeVisible();
  }
  await button(page, 'More details').click();
  await fill(page, 'Yards per skein', '1,100');
  await fill(page, 'How much do you have?', '2,5');
  await button(page, 'Add to stash').click();
  await expect(button(page, /^Cascade, 2.5 skeins/)).toBeVisible();
  expect(Number((await a.all())[0].yardage_per_skein)).toBe(1100);
  expect(await a.all()).toHaveLength(1);
});

test('switching type resets the unit and drops hidden fields; needles need no amount', async ({ page }) => {
  const a = await setup(page);
  await openAdd(page);
  await button(page, 'Yarn').click();
  await fill(page, 'Yarn name', 'Rios');
  await fill(page, 'How much do you have?', '3');
  await button(page, 'Fabric').click();
  await fill(page, 'Brand', 'Kona');
  await button(page, 'Add to stash').click();
  await expect(button(page, /^Kona, 3 yards/)).toBeVisible();
  expect((await a.all())[0]).toMatchObject({ name: null, stash_unit: 'yards' });

  await button(page, 'Add to stash').click();
  await button(page, 'Needle or hook').click();
  await fill(page, 'Size in mm', '4');
  await button(page, 'Add to stash').click();
  await expect(button(page, /^Needle, 4 mm$/)).toBeVisible();
  expect((await a.all())[1]).toMatchObject({ stash_unit: null, stash_status: 'in_stash' });
});

test('add from stash: search by code, read-only summary, warning, used up', async ({ page }) => {
  const a = await setup(page, [YARN, FLOSS, `'thread/floss', 'DMC', 'Dark Red', '498', 2, 'skeins', false`]);
  await openProject(page);
  await choose(page);
  await page.getByLabel('Search materials').last().fill('321');
  await expect(button(page, /^DMC 498/)).toHaveCount(0);
  await button(page, /^DMC 321, Christmas Red, 4 cards$/).click();
  await expect(page.getByLabel('Brand', { exact: true })).toHaveCount(0);
  await expect(page.getByText('You have 4 cards.', { exact: false })).toBeVisible();

  await button(page, 'Change').click();
  await button(page, /^Malabrigo/).click();
  await fill(page, 'How much did you use?', 'abc');
  await button(page, 'Add to project').click();
  await expect(page.getByText('Enter a number, like 2 or 2.5.')).toBeVisible();
  await fill(page, 'How much did you use?', '150');
  await button(page, 'grams').click();
  await button(page, 'Add to project').click();
  await expect(page.getByText('Used 150 grams')).toBeVisible();
  expect(await a.stock()).toContain('6.5 skeins in_stash');

  await button(page, 'Add what you used').click();
  await choose(page);
  await button(page, /^Malabrigo/).click();
  await fill(page, 'How much did you use?', '50');
  await button(page, 'Add to project').click();
  await expect(dialog(page)).toContainText('Your stash has 6.5 skeins.');
  await answer(page, 'Change amount');
  expect(await a.links()).toHaveLength(1);
  await button(page, 'Add to project').click();
  await answer(page, 'Add anyway');
  await expect(page.getByText('Used 50 skeins')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(await a.stock()).toContain('0 skeins used_up');
});

test('favorites: pick one, add to stash with cards, remove; failures change nothing', async ({ page }) => {
  const a = await setup(page, [`'thread/floss', 'DMC', 'Red', '321', null, null, true`]);
  await openStash(page);
  await button(page, 'Favorites').click();
  await button(page, 'Add DMC 321, Red to stash').click();
  await fill(page, 'How much do you have?', '1');
  await button(page, 'cards').click();
  let restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Add to stash').click();
  await expect(dialog(page)).toContainText('Couldn’t add to stash');
  await answer(page, 'OK');
  await restore();
  await button(page, 'Add to stash').click();
  await expect(button(page, /^DMC 321, Red, 1 card$/)).toBeVisible();
  expect(await a.stock()).toBe('1 cards in_stash');

  restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Remove DMC 321, Red from favorites').click();
  await expect(dialog(page)).toContainText('Couldn’t update favorites');
  await answer(page, 'OK');
  await expect(button(page, 'Remove DMC 321, Red from favorites')).toBeVisible();
  await restore();

  await page.getByRole('tab', { name: /journal/i }).click();
  await openProject(page);
  await choose(page);
  await button(page, 'Favorites').click();
  await button(page, /^DMC 321, Red/).click();
  await button(page, 'Add to project').click();
  await expect(page.getByText('Add amount used')).toBeVisible();
  expect(await a.links()).toHaveLength(1);
});

test('retrying a failed project link does not make a second material', async ({ page }) => {
  const a = await setup(page);
  await openProject(page);
  await button(page, 'Yarn').click();
  await fill(page, 'Brand', 'Orphan');
  const restore = await breakRequests(page, /rpc\/use_material/, ['POST']);
  await button(page, 'Add to project').click();
  await expect(page.getByText('Couldn’t save. Check your connection and try again.')).toBeVisible();
  await restore();
  await fill(page, 'Color', 'Red');
  await button(page, 'Add to project').click();
  await expect(button(page, /^Edit Orphan/)).toBeVisible();
  const all = await a.all();
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ color_name: 'Red', quantity_in_stash: null });
  expect(await a.links()).toHaveLength(1);
});

for (const [lost, path] of [['material', MATERIALS], ['project', USE]] as const) {
  test(`a new material is saved once when the ${lost} reply is lost`, async ({ page }) => {
    const a = await setup(page);
    await openProject(page);
    await button(page, 'Yarn').click();
    await fill(page, 'Brand', 'Once');
    await fill(page, 'How much did you use?', '2');
    await page.getByLabel('Keep in stash').click();
    await fill(page, 'How much is left?', '3');
    await loseReply(page, path, ['POST']);
    await button(page, 'Add to project').click();
    await expect(page.getByText('Couldn’t save.', { exact: false })).toBeVisible();
    await fill(page, 'How much did you use?', '1,5'); // and they change their mind in between
    await button(page, 'Add to project').click();
    await backOnProject(page);
    expect(await a.all()).toHaveLength(1);
    expect(await a.stock()).toBe('3 skeins in_stash');
    const links = await a.links();
    expect(links).toHaveLength(1);
    expect(links[0].quantity_used).toBe('1.5');
    expect(Number(links[0].stash_deducted)).toBe(1.5);
  });
}

test('a new material: what was used, and what is left, are both saved as typed', async ({ page }) => {
  const a = await setup(page);
  const add = async (used: string, left: string | null, prepare: () => Promise<void>) => {
    await prepare();
    await fill(page, 'How much did you use?', used);
    if (left !== null) { await page.getByLabel('Keep in stash').click(); await fill(page, 'How much is left?', left); }
    await button(page, 'Add to project').click();
    await backOnProject(page);
  };
  await openProject(page);
  // Used comes before the stash, and its number is checked.
  await button(page, 'Yarn').click();
  await expect(page.getByText('How much is left?')).toHaveCount(0);
  const top = async (text: string) => (await page.getByText(text, { exact: true }).filter({ visible: true }).boundingBox())!.y;
  expect(await top('How much did you use?')).toBeLessThan(await top('Keep in stash'));
  await fill(page, 'Brand', 'Grams');
  await fill(page, 'How much did you use?', 'abc');
  await button(page, 'Add to project').click();
  await expect(page.getByText('Enter a number, like 2 or 2.5.')).toBeVisible();
  await add('150', '4', async () => { await button(page, 'grams').click(); await button(page, 'More details').click(); await fill(page, 'Grams per skein', '100'); });

  await button(page, 'Add what you used').click();
  await add('2', '0', async () => { await button(page, 'Yarn').click(); await fill(page, 'Brand', 'Finished'); });
  await button(page, 'Add what you used').click();
  await add('80', '1', async () => { await button(page, 'Yarn').click(); await fill(page, 'Brand', 'NoWeight'); await button(page, 'yards').click(); });
  await button(page, 'Add what you used').click();
  await add('1', null, async () => { await button(page, 'Thread or floss').click(); await fill(page, 'Number', '336'); });

  expect(await a.stock()).toBe('4 skeins in_stash; 0 skeins used_up; 1 skeins in_stash; none');
  const used = Object.fromEntries((await sql(page, `select m.brand, pm.quantity_used, pm.stash_deducted::float d from project_materials pm join materials m on m.id = pm.material_id where m.user_id = '${a.id}'`)).map((r) => [r.brand, `${r.quantity_used} / ${r.d}`]));
  expect(used).toEqual({ Grams: '150 grams / 1.5', Finished: '2 / 2', NoWeight: '80 yards / 0', null: '1 skein / 0' });
});

test('using a saved material: one link after a lost reply, and the amount last typed', async ({ page }) => {
  const a = await setup(page, [YARN, FLOSS]);
  await openProject(page);
  await choose(page);
  await button(page, /^Malabrigo/).click();
  await fill(page, 'How much did you use?', '2');
  await loseReply(page, USE, ['POST']);
  await button(page, 'Add to project').click();
  await expect(page.getByText('Couldn’t add it.', { exact: false })).toBeVisible();
  await fill(page, 'How much did you use?', '3');
  await button(page, 'Add to project').click();
  await backOnProject(page);
  expect(await a.links()).toHaveLength(1);
  expect((await a.links())[0].quantity_used).toBe('3');
  expect(await a.stock()).toBe('5 skeins in_stash; 4 cards in_stash');

  // Choosing another one instead takes back what may have been added.
  await button(page, 'Add what you used').click();
  await choose(page);
  await button(page, /^Malabrigo/).click();
  await fill(page, 'How much did you use?', '1');
  await page.unroute(USE);
  await loseReply(page, USE, ['POST']);
  await button(page, 'Add to project').click();
  await expect(page.getByText('Couldn’t add it.', { exact: false })).toBeVisible();
  await button(page, 'Change').click();
  await button(page, /^DMC 321/).click();
  await button(page, 'Add to project').click();
  await backOnProject(page);
  await expect.poll(async () => (await a.links()).length).toBe(2);
  expect(await a.stock()).toBe('5 skeins in_stash; 4 cards in_stash');
});

test('adding to the stash, one or several, survives lost replies', async ({ page }) => {
  const a = await setup(page);
  await openAdd(page);
  await button(page, 'Thread or floss').click();
  await page.getByLabel('Add several colors').click();
  await fill(page, 'Brand', 'DMC');
  for (const [i, color] of ['Ecru', 'Navy'].entries()) {
    await fill(page, 'Color', color);
    await fill(page, 'How much do you have?', '1');
    await loseReply(page, MATERIALS, ['POST']);
    await button(page, 'Save and add another').click();
    await expect(page.getByText('Couldn’t save.', { exact: false })).toBeVisible();
    await page.unroute(MATERIALS);
    await button(page, 'Save and add another').click();
    await expect(page.getByText(i ? 'Navy saved. 2 colors so far.' : 'Ecru saved. 1 color so far.')).toBeVisible();
  }
  await button(page, 'Done').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, /^DMC, Navy, 1 skein$/)).toBeVisible();
  expect((await a.all()).map((m) => m.color_name)).toEqual(['Ecru', 'Navy']);
});

test('giving up after the project link fails leaves nothing half saved, unless it is in the stash', async ({ page }) => {
  const a = await setup(page);
  const giveUp = async () => {
    await button(page, 'Add to project').click();
    await expect(page.getByText('Couldn’t save.', { exact: false })).toBeVisible();
    await button(page, 'Cancel').click();
    await answer(page, 'Discard');
    await backOnProject(page);
  };
  await openProject(page);
  const restore = await breakRequests(page, USE, ['POST']);
  await button(page, 'Yarn').click();
  await fill(page, 'Brand', 'Unwanted');
  await giveUp();
  await expect.poll(async () => (await a.all()).length).toBe(0);

  await button(page, 'Add what you used').click();
  await button(page, 'Yarn').click();
  await fill(page, 'Brand', 'Kept');
  await fill(page, 'How much did you use?', '2');
  await page.getByLabel('Keep in stash').click();
  await fill(page, 'How much is left?', '3');
  await giveUp();
  await expect.poll(a.stock).toBe('3 skeins in_stash');
  await restore();

  // Even when the project had it, and only the reply was lost.
  await loseReply(page, USE, ['POST']);
  await button(page, 'Add what you used').click();
  await button(page, 'Yarn').click();
  await fill(page, 'Brand', 'Ghost');
  await giveUp();
  await expect.poll(async () => (await a.all()).map((m) => m.brand)).toEqual(['Kept']);
  expect(await a.links()).toHaveLength(0);
});

test('All keeps everything, here and when choosing one for a project', async ({ page }) => {
  const a = await setup(page, [YARN, `'thread/floss', 'DMC', 'Navy', '336', null, null, false`, `'fabric', 'Liberty', 'Wiltshire', null, 0, 'yards', true`]);
  await sql(page, `update materials set stash_status = 'used_up' where user_id = '${a.id}' and brand = 'Liberty'`);
  await openStash(page);
  await expect(button(page, /^Malabrigo/)).toBeVisible();
  await expect(button(page, /^DMC/)).toHaveCount(0);
  await button(page, 'All').click();
  for (const name of [/^Malabrigo, Teal, 412, 8 skeins$/, /^DMC 336, Navy$/, /^Liberty, Wiltshire, 0 yards, Used up$/]) await expect(button(page, name)).toBeVisible();
  // The hearts and baskets say which one they mean.
  await expect(button(page, 'Add DMC 336, Navy to favorites')).toBeVisible();
  await expect(button(page, 'Add DMC 336, Navy to stash')).toBeVisible();
  await expect(button(page, 'Remove Liberty, Wiltshire from favorites')).toBeVisible();
  // Swatches are drawn for everyone and read to no one.
  await expect(page.getByTestId('swatch').filter({ visible: true })).toHaveCount(3);
  for (const swatch of await page.getByTestId('swatch').filter({ visible: true }).all()) await expect(swatch).toHaveAttribute('aria-hidden', 'true');

  await page.getByRole('tab', { name: /journal/i }).click();
  await openProject(page);
  await expect(button(page, 'Add from stash')).toHaveCount(0);
  await choose(page);
  await expect(button(page, /^Malabrigo/)).toBeVisible();
  await expect(button(page, /^DMC/)).toHaveCount(0);
  await button(page, 'Favorites').click();
  await expect(button(page, /^Liberty/)).toBeVisible();
  await expect(button(page, /^Malabrigo/)).toHaveCount(0);
  await button(page, 'All').click();
  await page.getByLabel('Search materials').last().fill('336');
  await button(page, /^DMC 336, Navy$/).click();
  await fill(page, 'How much did you use?', '1');
  await button(page, 'Add to project').click();
  await backOnProject(page);
  expect((await a.links())[0].quantity_used).toBe('1 skein');
});

test('a late list from an earlier opening is ignored', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await openProject(page);
  let first = true;
  await page.route(MATERIALS, async (route) => {
    if (!first || route.request().method() !== 'GET') return route.fallback();
    first = false;
    const response = await route.fetch();
    await new Promise((done) => setTimeout(done, 1500));
    await route.fulfill({ response }).catch(() => {});
  });
  await button(page, 'Choose one I’ve saved').click();
  await expect.poll(() => first).toBe(false);
  await button(page, 'Close').click();
  await sql(page, `update materials set brand = 'Newer' where user_id = '${a.id}'`);
  await choose(page);
  await expect(button(page, /^Newer/)).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(button(page, /^Newer/)).toBeVisible();
  await expect(button(page, /^Malabrigo/)).toHaveCount(0);
});

test('a blank material is not saved', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await openProject(page);
  await button(page, 'Yarn').click();
  await button(page, 'Add to project').click();
  await expect(page.getByText('Add a brand or color so you can recognize it.')).toBeVisible();
  await button(page, 'Needle or hook').click();
  await button(page, 'Add to project').click();
  await expect(page.getByText('Add a size, kind or brand so you can recognize it.')).toBeVisible();
  expect(await a.all()).toHaveLength(1);
  await fill(page, 'US size', 'US 7');
  await expect(page.getByText('so you can recognize it.', { exact: false })).toHaveCount(0);
  await button(page, 'Add to project').click();
  await backOnProject(page);
  expect(await a.all()).toHaveLength(2);
});

test('removing from the stash keeps other edits, and delete from a project says how far it goes', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await sql(page, `insert into project_materials (project_id, material_id) select p.id, m.id from projects p, materials m where p.title = 'ProjA' and p.user_id = '${a.id}' and m.user_id = '${a.id}'`);
  await page.getByText('ProjA').click();
  await button(page, /^Edit Malabrigo/).click();
  await fill(page, 'Color', 'Sea');
  let restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Remove from stash').click();
  await answer(page, 'Remove');
  await expect(page.getByText('Couldn’t remove it from your stash.', { exact: false })).toBeVisible();
  await restore();
  await button(page, 'Remove from stash').click();
  await answer(page, 'Remove');
  await expect(button(page, 'Remove from stash')).toHaveCount(0);
  expect(await a.stock()).toBe('none');
  await expect(input(page, 'Color')).toHaveValue('Sea');
  await button(page, 'Delete material').click();
  await expect(dialog(page)).toContainText('Delete Malabrigo, Teal, 412?');
  await expect(dialog(page)).toContainText('gone from the project that uses it. This can’t be undone. To take it off this project only, go back and remove it there.');
  await answer(page, 'Cancel');
  await button(page, 'Save changes').click();
  await expect(page.getByText('Edit material')).toBeHidden();
  expect((await a.all())[0].color_name).toBe('Sea');
});

test('unsaved changes are protected after a failed save, after a bulk save, and when editing', async ({ page }) => {
  const a = await setup(page);
  await openAdd(page);
  await button(page, 'Thread or floss').click();
  await fill(page, 'Brand', 'DMC');
  await fill(page, 'Color', 'Red');
  await fill(page, 'How much do you have?', '3');
  await button(page, 'cards').click();
  const restore = await breakRequests(page, MATERIALS, ['POST']);
  await button(page, 'Add to stash').click();
  await expect(page.getByText('Couldn’t save.', { exact: false })).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(dialog(page)).toContainText('Discard changes?');
  await answer(page, 'Keep editing');
  await restore();

  await page.getByLabel('Add several colors').click();
  await button(page, 'Save and add another').click();
  await expect(page.getByText('Red saved. 1 color so far.')).toBeVisible();
  await expect(input(page, 'Color')).toHaveValue('');
  await expect(input(page, 'Brand')).toHaveValue('DMC');
  await fill(page, 'Color', 'Blue');
  await button(page, 'Save and add another').click();
  await expect(page.getByText('Blue saved. 2 colors so far.')).toBeVisible();
  await expect(button(page, 'Cancel')).toHaveCount(0);
  await expect(button(page, 'Done')).toBeVisible();
  await fill(page, 'Color', 'Unsaved');
  await button(page, 'Cancel').click();
  await expect(dialog(page)).toContainText('Discard changes?');
  await answer(page, 'Discard');
  await expect(button(page, /^DMC, Blue, 3 cards/)).toBeVisible();
  expect((await a.all()).map((m) => m.color_name)).toEqual(['Red', 'Blue']);

  await button(page, /^DMC, Blue/).click();
  await fill(page, 'Color', 'Navy');
  await button(page, 'Cancel').click();
  await expect(dialog(page)).toContainText('Discard changes?');
  await answer(page, 'Discard');
  await button(page, /^DMC, Blue/).click();
  await expect(input(page, 'Color')).toHaveValue('Blue');
  await button(page, 'Cancel').click(); // nothing changed, so no question
  await expect(page.getByText('Edit material')).toHaveCount(0);
});

test('delete says which projects lose it, and a failure keeps it', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await sql(page, `insert into project_materials (project_id, material_id) select p.id, m.id from projects p, materials m where p.user_id = '${a.id}' and m.user_id = '${a.id}'`);
  await openStash(page);
  await button(page, /^Malabrigo/).click();
  const restore = await breakRequests(page, MATERIALS, ['DELETE']);
  await button(page, 'Delete material').click();
  await expect(dialog(page)).toContainText('Delete Malabrigo, Teal, 412?It will be gone from your stash and the 2 projects that use it. This can’t be undone.');
  await answer(page, 'Delete');
  await expect(page.getByText('Couldn’t delete it.', { exact: false })).toBeVisible();
  await restore();
  await button(page, 'Delete material').click();
  await answer(page, 'Delete');
  await expect(page.getByText('What’s in your stash?')).toBeVisible();
  expect(await a.all()).toHaveLength(0);
});

test('stash list: search, filter that clears itself, remove', async ({ page }) => {
  const a = await setup(page, [YARN, FLOSS, KONA]);
  await openStash(page);
  await expect(page.getByText('In stash')).toHaveCount(0);
  await page.getByLabel('Search materials').fill('red 321');
  await expect(button(page, /^DMC/)).toBeVisible();
  await expect(button(page, /^Kona/)).toHaveCount(0);
  await button(page, 'Clear search').click();

  await button(page, /^Type/).click();
  await button(page, 'Fabric').click();
  await expect(page.getByText('All types')).toHaveCount(0); // the sheet has finished closing
  await expect(button(page, /^Malabrigo/)).toHaveCount(0);
  await button(page, /^Kona/).click({ delay: 800 });
  const restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Remove 1 from stash').click();
  await answer(page, 'Remove');
  await expect(dialog(page)).toContainText('Couldn’t remove from stash');
  await answer(page, 'OK');
  await expect(button(page, /Kona, Flax, 2 yards/)).toBeVisible();
  await restore();
  await button(page, 'Remove 1 from stash').click();
  await answer(page, 'Remove');
  await expect(button(page, /^Malabrigo/)).toBeVisible();
  expect((await a.all()).find((m) => m.brand === 'Kona').quantity_in_stash).toBeNull();
});

// These share one "next scan" reply, so they run in order.
test.describe.serial('scanning', () => {
  /** The question about sending photos to an AI company comes up once per account. */
  const allow = async (page: Page) => {
    const asked = await page.evaluate(() => (window as any).askedAboutAi);
    if (asked) return;
    await answer(page, 'Allow');
    await page.evaluate(() => { (window as any).askedAboutAi = true; });
  };

  test('asks before sending a photo to an AI company, and remembers only a yes', async ({ page }) => {
    await setup(page, [], { paid: true });
    await openAdd(page);
    let sent = 0;
    page.on('request', (r) => { if (r.url().includes('scan-material-label') && r.method() === 'POST') sent++; });
    await button(page, 'Scan a label').click();
    await expect(dialog(page)).toContainText('Anthropic');
    await answer(page, 'Not now');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Take a photo and we’ll fill this in.')).toBeVisible();
    expect(sent).toBe(0);
    await scan(page, { brand: 'DMC', material_type: 'yarn' });
    expect(sent).toBe(1);
    await button(page, 'Scan a label').click();
    await expect.poll(() => sent).toBe(2);
    await expect(dialog(page)).toHaveCount(0);
  });

  const scan = async (page: Page, reply: object) => {
    await control(page, 'next-scan', { text: JSON.stringify(reply) });
    await button(page, 'Scan a label').click();
    await allow(page);
    await expect(page.getByText('Filled in below. Check it over.')).toBeVisible();
  };

  test('free accounts go to the upgrade screen', async ({ page }) => {
    await setup(page);
    await openAdd(page);
    await button(page, 'Scan a label').click();
    await expect(page.getByText('What is it?')).toBeHidden();
    await expect(page.getByText(/once/i).filter({ visible: true }).first()).toBeVisible();
  });

  test('odd replies are cleaned up and can be saved', async ({ page }) => {
    const a = await setup(page, [], { paid: true });
    await openAdd(page);
    await scan(page, { brand: 'DMC', color_name: 'Red', color_code: 321, name: 'Mouliné', material_type: 'thread/floss', fiber_content: ['100%', 'cotton'], yarn_weight: { a: 1 } });
    await expect(input(page, 'Number')).toHaveValue('321');
    await fill(page, 'How much do you have?', '3');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^DMC 321, Red, 3 skeins$/)).toBeVisible();
    expect((await a.all())[0]).toMatchObject({ name: null, color_code: '321', fiber_content: '100%, cotton', yarn_weight: null });
  });

  test('odd replies from an older function are cleaned up in the app too', async ({ page }) => {
    await setup(page, [], { paid: true });
    await openAdd(page);
    await page.route(/functions\/v1\/scan-material-label/, (r) => r.fulfill({ json: { brand: { a: 1 }, color_code: 498, material_type: 'yarn', needle_size_mm: 5 } }));
    await button(page, 'Scan a label').click();
    await allow(page);
    await expect(input(page, 'Color code')).toHaveValue('498');
    await expect(input(page, 'Brand')).toHaveValue('');
  });

  test('a needle size is kept for needles only', async ({ page }) => {
    const a = await setup(page, [], { paid: true });
    await openAdd(page);
    await scan(page, { brand: 'Cascade', name: 220, material_type: 'yarn', yarn_weight: 'Worsted (4)', needle_size_mm: 5, needle_size_us: 'US 8' });
    await expect(input(page, 'Yarn name')).toHaveValue('220');
    await fill(page, 'How much do you have?', '2');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^Cascade 220, Worsted/)).toBeVisible();
    await button(page, 'Add to stash').click();
    await scan(page, { material_type: 'hook', needle_size_mm: '4.0 mm', needle_size_us: 'G-6' });
    await expect(input(page, 'Size in mm')).toHaveValue('4');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^Needle, 4 mm/)).toBeVisible();
    const all = await a.all();
    expect(all[0]).toMatchObject({ needle_size_mm: null, needle_size_us: null });
    expect(Number(all[1].needle_size_mm)).toBe(4);
  });

  test('a failed scan quietly leaves the form as it was', async ({ page }) => {
    await setup(page, [], { paid: true });
    await openAdd(page);
    await button(page, 'Yarn').click();
    await fill(page, 'Brand', 'Mine');
    await control(page, 'next-scan', { status: 500 });
    await button(page, 'Scan a label').click();
    await allow(page);
    await expect(page.getByText('Take a photo and we’ll fill this in.')).toBeVisible();
    await expect(input(page, 'Brand')).toHaveValue('Mine');
    await expect(dialog(page)).toHaveCount(0);
  });
});

/** What a larger text setting does: every font size and line height grows by `scale`. */
async function growText(page: Page, scale: number) {
  await page.evaluate((k) => {
    for (const e of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      const hasText = Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent!.trim());
      if (e.dataset.grown || !(hasText || /INPUT|TEXTAREA/.test(e.tagName))) continue;
      const style = getComputedStyle(e);
      const [font, line] = [parseFloat(style.fontSize), parseFloat(style.lineHeight)];
      e.dataset.grown = '1';
      e.style.fontSize = `${font * k}px`;
      if (line) e.style.lineHeight = `${line * k}px`;
    }
  }, scale);
}

// Pictures for eyeballing, and a check that nothing runs off the side or is too small to tap.
for (const [name, width, height, scale] of [['320', 320, 568, 1], ['390', 390, 844, 1], ['430', 430, 932, 1], ['320-short', 320, 300, 1], ['320-large-text', 320, 568, 1.3]] as const) {
  test(`pictures at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const a = await start(page, { projects: 3 });
    await sql(page, `insert into materials (user_id, material_type, brand, name, color_name, color_code, quantity_in_stash, stash_unit, stash_status, is_favorited) values
      ('${a.id}', 'yarn', 'Hedgehog Fibres', 'Skinny Singles Limited Edition', 'Dragonfly over the marsh', 'HF-1204', 112.25, 'skeins', 'reserved', false),
      ('${a.id}', 'yarn', 'Malabrigo', 'Rios', 'Teal Feather', '412', 0, 'skeins', 'used_up', false), ('${a.id}', 'fabric', 'Liberty', null, 'Wiltshire', null, null, null, 'in_stash', true),
      ('${a.id}', 'thread/floss', 'DMC', null, 'Navy', '336', 2, 'skeins', 'in_stash', true), ('${a.id}', 'thread/floss', 'DMC', null, 'Ecru', '712', null, null, 'in_stash', false),
      ('${a.id}', 'other', 'Dritz', null, 'Black', null, 12, 'pieces', 'in_stash', false), ('${a.id}', 'fabric', 'Kona', null, 'Coral', null, 1.5, 'yards', 'in_stash', false)`);
    await page.reload();
    const shot = async (step: string) => {
      await page.waitForTimeout(450);
      if (scale > 1) await growText(page, scale);
      const wrong = await page.evaluate((w) => {
        // A row of chips that scrolls sideways may run past the edge.
        const inRow = (e: HTMLElement | null): boolean => !!e && (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 || inRow(e.parentElement));
        return Array.from(document.querySelectorAll<HTMLElement>('input, [role=button], [role=switch]'))
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && e.checkVisibility() && (r.right > w + 1 || r.left < -1) && !inRow(e); }).map((e) => e.getAttribute('aria-label') ?? e.innerText);
      }, width);
      expect(wrong, step).toEqual([]);
      await page.screenshot({ path: `e2e/shots/materials-${name}-${step}.png` });
    };
    const bottom = (label: string) => button(page, label).scrollIntoViewIfNeeded();
    await openStash(page);
    await expect(button(page, /^Hedgehog/)).toBeVisible();
    await button(page, 'Show used up').click();
    await shot('stash');
    await button(page, /^Hedgehog/).click({ delay: 800 });
    await shot('selecting');
    await button(page, 'Cancel').click();
    await button(page, 'All').click();
    await shot('all');
    const small = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[aria-label*=" favorites"], [aria-label$=" to stash"]')).filter((e) => e.checkVisibility())
      .map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
    expect(small).toBe(0);
    await button(page, 'Favorites').click();
    await shot('favorites');
    await button(page, 'Add Liberty, Wiltshire to stash').click();
    await shot('add-sheet');
    await button(page, 'Close').click();
    await button(page, 'Stash').click();
    await button(page, /^DMC 336/).click();
    await shot('edit');
    await bottom('Delete material');
    await shot('edit-end');
    await button(page, 'Cancel').click();
    await button(page, 'Add to stash').click();
    await shot('add');
    await button(page, 'Thread or floss').click();
    await page.getByLabel('Add several colors').click();
    await fill(page, 'Brand', 'DMC');
    await fill(page, 'Color', 'Ecru');
    await fill(page, 'How much do you have?', '1');
    await button(page, 'Save and add another').click();
    await bottom('Save and add another');
    await shot('several');
    await button(page, 'Done').click();
    await page.getByRole('tab', { name: /journal/i }).click();
    await page.getByText('Granny square blanket').click();
    await button(page, 'Add what you used').click();
    await shot('project');
    await choose(page);
    await expect(button(page, /^DMC/)).toBeVisible();
    await shot('picker');
    await button(page, 'All').click();
    await page.getByLabel('Search materials').last().fill('zzz');
    await shot('picker-none');
    await page.getByLabel('Search materials').last().fill('hedge');
    await button(page, /^Hedgehog/).click();
    await shot('use');
    await button(page, 'Change').click();
    await button(page, 'Close').click();
    await button(page, 'Yarn').click();
    await button(page, 'Add to project').click();
    await bottom('Add to project');
    await shot('project-blank');
    await fill(page, 'Brand', 'Malabrigo');
    await fill(page, 'How much did you use?', '150');
    await button(page, 'grams').click();
    await page.getByLabel('Keep in stash').click();
    await fill(page, 'How much is left?', '3');
    await input(page, 'How much did you use?').scrollIntoViewIfNeeded();
    await shot('project-used');
    await bottom('Add to project');
    await shot('project-end');
  });
}

test('pictures of every swatch, enlarged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1500 });
  const a = await start(page, { projects: 1 });
  const colors = ['Navy', 'Red', 'Ecru', 'Teal', 'Black', 'White', '3865'];
  for (const type of ['yarn', 'thread/floss', 'fabric', 'other']) {
    await sql(page, `insert into materials (user_id, material_type, brand, color_name) values ${colors.map((c) => `('${a.id}', '${type}', 'B', '${c}')`).join(', ')}`);
  }
  await sql(page, `insert into materials (user_id, material_type, needle_type, needle_material) values ('${a.id}', 'needle', 'straight', 'bamboo'), ('${a.id}', 'needle', 'crochet hook', 'metal'), ('${a.id}', 'needle', 'crochet hook', 'wood')`);
  await openStash(page);
  await button(page, 'All').click();
  await expect(page.getByTestId('swatch').filter({ visible: true }).first()).toBeVisible();
  // Only the browser is told to draw them larger, on one sheet.
  await page.evaluate(() => {
    const sheet = document.createElement('div');
    sheet.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#FAF8F5;display:flex;flex-wrap:wrap;gap:12px;padding:12px;align-content:flex-start;zoom:1.6';
    for (const swatch of Array.from(document.querySelectorAll('[data-testid=swatch]'))) if (swatch.checkVisibility()) sheet.append(swatch.cloneNode(true));
    document.body.append(sheet);
  });
  await page.screenshot({ path: 'e2e/shots/materials-swatches.png', clip: { x: 0, y: 0, width: 390, height: 560 } });
});
