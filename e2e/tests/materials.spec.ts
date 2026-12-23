import type { Page } from '@playwright/test';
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
const openProject = async (page: Page) => { await page.getByText('ProjA').click(); await button(page, 'Add material').click(); await expect(page.getByText('What is it?')).toBeVisible(); };
/** Makes matching requests fail, as if offline. Returns a function that brings them back. */
async function breakRequests(page: Page, path: RegExp, methods: string[]) {
  await page.route(path, (route) => (methods.includes(route.request().method()) ? route.fulfill({ status: 500, json: { message: 'broken' } }) : route.fallback()));
  return () => page.unroute(path);
}
const MATERIALS = /\/rest\/v1\/materials/;

test('editing leaves the stash alone unless it was edited', async ({ page }) => {
  const a = await setup(page, [YARN]);
  await openStash(page);
  await button(page, /^Malabrigo/).click();
  await expect(input(page, 'How much do you have?')).toHaveValue('8');
  await sql(page, `update materials set quantity_in_stash = 6 where user_id = '${a.id}'`); // changed elsewhere meanwhile
  await fill(page, 'Color', 'Deep teal');
  await button(page, 'Save changes').click();
  await expect(button(page, /^Malabrigo, Deep teal, 412, 6 skeins/)).toBeVisible();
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
  await edit(() => page.getByLabel('Keep in stash').click(), 'none');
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
  await fill(page, 'Yarn line', 'Rios');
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
  await expect(button(page, /^Needle — 4mm$/)).toBeVisible();
  expect((await a.all())[1]).toMatchObject({ stash_unit: null, stash_status: 'in_stash' });
});

test('add from stash: search by code, read-only summary, warning, used up', async ({ page }) => {
  const a = await setup(page, [YARN, FLOSS, `'thread/floss', 'DMC', 'Dark Red', '498', 2, 'skeins', false`]);
  await openProject(page);
  await button(page, 'Add from stash').click();
  await page.getByPlaceholder('Search name, color or code').last().fill('321');
  await expect(button(page, /^DMC, Dark Red/)).toHaveCount(0);
  await button(page, /^DMC, Christmas Red, 321, 4 cards/).click();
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

  await button(page, 'Add material').click();
  await button(page, 'Add from stash').click();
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
  await button(page, 'Add DMC to stash').click();
  await fill(page, 'How much do you have?', '1');
  await button(page, 'cards').click();
  let restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Add to stash').click();
  await expect(dialog(page)).toContainText('Could not add to stash');
  await answer(page, 'OK');
  await restore();
  await button(page, 'Add to stash').click();
  await expect(button(page, /^DMC, Red, 321, 1 card$/)).toBeVisible();
  expect(await a.stock()).toBe('1 cards in_stash');

  restore = await breakRequests(page, MATERIALS, ['PATCH']);
  await button(page, 'Remove DMC from favorites').click();
  await expect(dialog(page)).toContainText('Could not update favorites');
  await answer(page, 'OK');
  await expect(button(page, 'Remove DMC from favorites')).toBeVisible();
  await restore();

  await page.getByRole('tab', { name: /journal/i }).click();
  await openProject(page);
  await button(page, 'Pick from favorites').click();
  await button(page, /^DMC, Red/).click();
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
  await expect(page.getByText('Could not save. Check your connection and try again.')).toBeVisible();
  await restore();
  await fill(page, 'Color', 'Red');
  await button(page, 'Add to project').click();
  await expect(button(page, 'Edit Orphan')).toBeVisible();
  const all = await a.all();
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ color_name: 'Red', quantity_in_stash: null });
  expect(await a.links()).toHaveLength(1);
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
  await expect(page.getByText('Could not save.', { exact: false })).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(dialog(page)).toContainText('Discard changes?');
  await answer(page, 'Keep editing');
  await restore();

  await page.getByLabel('Add several colors').click();
  await button(page, 'Save and add another').click();
  await expect(page.getByText('Saved Red. 1 added so far.')).toBeVisible();
  await expect(input(page, 'Color')).toHaveValue('');
  await expect(input(page, 'Brand')).toHaveValue('DMC');
  await fill(page, 'Color', 'Blue');
  await button(page, 'Save and add another').click();
  await expect(page.getByText('Saved Blue. 2 added so far.')).toBeVisible();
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
  await expect(dialog(page)).toContainText('removed from 2 projects that use it');
  await answer(page, 'Delete');
  await expect(page.getByText('Could not delete.', { exact: false })).toBeVisible();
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
  await expect(dialog(page)).toContainText('Could not remove from stash');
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
  const scan = async (page: Page, reply: object) => {
    await control(page, 'next-scan', { text: JSON.stringify(reply) });
    await button(page, 'Scan a label').click();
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
    await scan(page, { brand: 'DMC', color_name: 'Red', color_code: 321, material_type: 'thread/floss', fiber_content: ['100%', 'cotton'], yarn_weight: { a: 1 } });
    await expect(input(page, 'Color code')).toHaveValue('321');
    await fill(page, 'How much do you have?', '3');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^DMC, Red, 321, 3 skeins/)).toBeVisible();
    expect((await a.all())[0]).toMatchObject({ color_code: '321', fiber_content: '100%, cotton', yarn_weight: null });
  });

  test('odd replies from an older function are cleaned up in the app too', async ({ page }) => {
    await setup(page, [], { paid: true });
    await openAdd(page);
    await page.route(/functions\/v1\/scan-material-label/, (r) => r.fulfill({ json: { brand: { a: 1 }, color_code: 498, material_type: 'yarn', needle_size_mm: 5 } }));
    await button(page, 'Scan a label').click();
    await expect(input(page, 'Color code')).toHaveValue('498');
    await expect(input(page, 'Brand')).toHaveValue('');
  });

  test('a needle size is kept for needles only', async ({ page }) => {
    const a = await setup(page, [], { paid: true });
    await openAdd(page);
    await scan(page, { brand: 'Cascade', material_type: 'yarn', yarn_weight: 'Worsted (4)', needle_size_mm: 5, needle_size_us: 'US 8' });
    await fill(page, 'How much do you have?', '2');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^Cascade, Worsted/)).toBeVisible();
    await button(page, 'Add to stash').click();
    await scan(page, { material_type: 'hook', needle_size_mm: '4.0 mm', needle_size_us: 'G-6' });
    await expect(input(page, 'Size in mm')).toHaveValue('4');
    await button(page, 'Add to stash').click();
    await expect(button(page, /^Needle — 4mm/)).toBeVisible();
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
    await expect(page.getByText('Take a photo and we’ll fill this in.')).toBeVisible();
    await expect(input(page, 'Brand')).toHaveValue('Mine');
    await expect(dialog(page)).toHaveCount(0);
  });
});

// Pictures for eyeballing, and a check that nothing runs off the side.
for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
  test(`pictures at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const a = await start(page, { projects: 3 });
    await sql(page, `insert into materials (user_id, material_type, brand, name, color_name, color_code, quantity_in_stash, stash_unit, stash_status, is_favorited) values
      ('${a.id}', 'yarn', 'Hedgehog Fibres', 'Skinny Singles Limited Edition', 'Dragonfly over the marsh', 'HF-1204', 112.25, 'skeins', 'reserved', false),
      ('${a.id}', 'yarn', 'Malabrigo', 'Rios', 'Teal Feather', '412', 0, 'skeins', 'used_up', false), ('${a.id}', 'fabric', 'Liberty', null, 'Wiltshire', null, null, null, 'in_stash', true)`);
    await page.reload();
    const shot = async (name: string) => {
      await page.waitForTimeout(450);
      const overflow = await page.evaluate((w) => Array.from(document.querySelectorAll<HTMLElement>('input, [role=button], [role=switch]'))
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && e.checkVisibility() && (r.right > w + 1 || r.left < -1); }).map((e) => e.getAttribute('aria-label') ?? e.innerText), width);
      expect(overflow, name).toEqual([]);
      await page.screenshot({ path: `e2e/shots/materials-${width}-${name}.png` });
    };
    const bottom = (label: string) => button(page, label).scrollIntoViewIfNeeded();
    await openStash(page);
    await expect(button(page, /^Hedgehog/)).toBeVisible();
    await button(page, 'Show used up').click();
    await shot('stash');
    await button(page, /^Hedgehog/).click({ delay: 800 });
    await shot('selecting');
    await button(page, 'Cancel').click();
    await button(page, 'Favorites').click();
    await shot('favorites');
    await button(page, 'Add Liberty to stash').click();
    await shot('add-sheet');
    await button(page, 'Close').click();
    await button(page, /^Hedgehog|^DMC/).click();
    await shot('edit');
    await bottom('Delete material');
    await shot('edit-end');
    await button(page, 'Cancel').click();
    await button(page, 'Stash').click();
    await button(page, 'Add to stash').click();
    await shot('add');
    await button(page, 'Thread or floss').click();
    await shot('add-floss');
    await page.getByLabel('Add several colors').click();
    await bottom('Save and add another');
    await button(page, 'Save and add another').click();
    await shot('add-end');
    await button(page, 'Yarn').click();
    await button(page, 'More details').click();
    await bottom('Save and add another');
    await shot('yarn-more');
    await button(page, 'Cancel').click();
    await answer(page, 'Discard');
    await page.getByRole('tab', { name: /journal/i }).click();
    await page.getByText('Granny square blanket').click();
    await button(page, 'Add material').click();
    await shot('project');
    await button(page, 'Add from stash').click();
    await expect(button(page, /^DMC/)).toBeVisible();
    await shot('picker');
    await button(page, /^Hedgehog/).click();
    await shot('use');
  });
}
