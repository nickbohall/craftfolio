import type { Page, Route } from '@playwright/test';
import { test, start, expect, sql } from '../fixtures';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).last();
const input = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true }).last();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const dialog = (page: Page) => page.locator('[data-testid^=native-]');
const answer = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).click();
const card = (page: Page, title: string) => button(page, new RegExp(`^${title}, .*\\d{4}$`));

type Row = { title: string; craft?: string; person?: string; status?: string; done?: string; photos?: number };
const quote = (v?: string | null) => (v == null ? 'null' : `'${v.replace(/'/g, "''")}'`);

/** An account with these projects. */
async function journal(page: Page, rows: Row[], options = {}) {
  const a = await start(page, options);
  for (const r of rows) {
    const [p] = await sql(page, `insert into projects (user_id, title, craft_type_id, made_for, status, date_completed)
      values ('${a.id}', ${quote(r.title)}, (select id from craft_types where name = ${quote(r.craft)}), ${quote(r.person)}, ${quote(r.status ?? 'completed')}, ${quote(r.done)}) returning id`);
    for (let i = 0; i < (r.photos ?? 0); i++) {
      const name = `${a.id}/${p.id}-${i}.jpg`;
      const url = `${new URL(page.url()).origin}/test/photos/${i + r.title.length}?/storage/v1/object/public/project-photos/${name}`;
      await sql(page, `insert into storage.objects (bucket_id, name, owner) values ('project-photos', '${name}', '${a.id}') returning id`);
      await sql(page, `insert into project_photos (project_id, storage_url, is_cover, sort_order) values ('${p.id}', '${url}', ${i === 0}, ${i}) returning id`);
    }
  }
  await page.reload();
  await expect(page.getByText(rows[0].title).first()).toBeVisible();
  return a;
}

const YARN = { material_type: 'yarn', brand: 'Mala', color_name: 'Teal', color_code: '412', quantity_in_stash: 8, stash_unit: 'skeins', weight_per_skein_grams: 100 };
type Link = [material: Record<string, string | number | boolean | null>, used: string | null, taken: number | null];

/** Opens a project that uses these materials. */
async function project(page: Page, links: Link[] = [], row: Partial<Row> = {}) {
  const a = await journal(page, [{ title: 'Blue scarf', done: '2026-02-03', ...row }]);
  for (const [m, used, taken] of links) {
    const values = Object.values(m).map((v) => (typeof v === 'string' ? quote(v) : String(v)));
    const [made] = await sql(page, `insert into materials (user_id, ${Object.keys(m).join(', ')}) values ('${a.id}', ${values.join(', ')}) returning id`);
    await sql(page, `insert into project_materials (project_id, material_id, quantity_used, stash_deducted)
      select id, '${made.id}', ${quote(used)}, ${taken} from projects where user_id = '${a.id}' returning id`);
  }
  await card(page, 'Blue scarf').click();
  await expect(button(page, 'Delete project')).toBeVisible();
  const stock = async () => (await sql(page, `select quantity_in_stash as q from materials where user_id = '${a.id}' order by created_at`)).map((m) => (m.q == null ? null : Number(m.q)));
  const uses = async () => (await sql(page, `select quantity_used as u from project_materials pm join projects p on p.id = pm.project_id where p.user_id = '${a.id}'`)).map((l) => l.u);
  const projects = async () => (await sql(page, `select id from projects where user_id = '${a.id}'`)).length;
  return { ...a, stock, uses, projects };
}

/** Holds back the reply to matching requests; the server has already done the work. */
async function delay(page: Page, path: RegExp, method: string, ms: number, only: (n: number) => boolean = () => true) {
  let n = 0;
  await page.route(path, async (route: Route) => {
    if (route.request().method() !== method || !only(++n)) return route.fallback();
    const response = await route.fetch();
    await new Promise((done) => setTimeout(done, ms));
    await route.fulfill({ response }).catch(() => {});
  });
}
/** The server does the work once, but the phone never hears back. */
async function loseReply(page: Page, path: RegExp) {
  let lost = false;
  await page.route(path, async (route) => {
    if (lost || route.request().method() !== 'POST') return route.fallback();
    lost = true;
    await route.fetch();
    await route.abort();
  });
}
async function broken(page: Page, path: RegExp, method: string) {
  const handler = (route: Route) => (route.request().method() === method ? route.fulfill({ status: 400, json: { message: 'broken' } }) : route.fallback());
  await page.route(path, handler);
  return () => page.unroute(path, handler);
}

// ---------------------------------------------------------------- journal

const GIFTS: Row[] = [
  { title: 'Lace shawl', craft: 'Knitting', person: 'Mom', done: '2025-12-20' },
  { title: 'Tote', craft: 'Sewing', person: ' mom', done: '2025-03-02' },
  { title: 'Bird pillow', craft: 'Needlepoint', person: 'Sam', done: '2025-12-01' },
  { title: 'Plant hanger', craft: 'Macramé', person: 'Mom', done: '2023-06-01' },
  { title: 'Test swatch', craft: 'Crochet', status: 'in_progress', done: '2026-01-05' },
];

test('journal: years, cards and search', async ({ page }) => {
  await journal(page, GIFTS, { paid: true });
  const years = page.getByRole('heading', { name: /^\d{4}$/ });
  await expect(years).toHaveText(['2026', '2025', '2023']);
  await button(page, 'Sorted by newest first').click();
  await expect(years).toHaveText(['2023', '2025', '2026']);

  // A card says it all in one label, and shows a gift tag, or the craft if it was for nobody.
  await expect(button(page, 'Lace shawl, made for Mom, finished, 2025')).toContainText('For Mom');
  await expect(button(page, 'Test swatch, in progress, 2026')).toContainText('Crochet');

  const cards = page.getByRole('button', { name: /, \d{4}$/ });
  const search = async (text: string, titles: string[]) => {
    await input(page, 'Search projects or people').fill(text);
    await expect(cards).toHaveCount(titles.length);
    for (const t of titles) await expect(card(page, t)).toBeVisible();
  };
  await search('mom 2025', ['Lace shawl', 'Tote']);
  await expect(years).toHaveText(['2025']); // still a heading: the journal as a whole has several years
  await search('december', ['Lace shawl', 'Bird pillow']);
  await search('DECEMBER sam', ['Bird pillow']);
  await search('macrame', ['Plant hanger']);
  await search('made for mom finished', ['Lace shawl', 'Tote', 'Plant hanger']);
  await search('in progress', ['Test swatch']);
  await search('mom 2026', []);
  await button(page, 'Clear filters').click();
  await expect(cards).toHaveCount(5);
});

test('journal: one entry per person, with counts', async ({ page }) => {
  await journal(page, GIFTS, { paid: true });
  await button(page, /^Made for\W*$/).click();
  await expect(button(page, 'Mom (3)')).toBeVisible();
  await expect(button(page, 'Sam (1)')).toBeVisible();
  await expect(page.getByRole('button', { name: /^\s*mom.*\(\d\)$/i })).toHaveCount(1);
  await button(page, 'Mom (3)').click();
  await expect(button(page, /^For Mom\W*$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /, \d{4}$/ })).toHaveCount(3);
});

test('journal: one year has no heading, and the free limit is mentioned quietly', async ({ page }) => {
  const a = await journal(page, [{ title: 'One', done: '2026-01-01' }]);
  await expect(page.getByRole('heading', { name: '2026' })).toHaveCount(0);
  await expect(page.getByText(/free projects/)).toHaveCount(0);
  const add = async (title: string) => {
    await sql(page, `insert into projects (user_id, title, date_completed) values ('${a.id}', '${title}', '2026-01-02') returning id`);
    await page.reload();
    await expect(card(page, title)).toBeVisible();
  };
  await add('Two');
  await expect(page.getByText('2 of 3 free projects')).toBeVisible();
  await add('Three');
  await expect(page.getByText('3 of 3 free projects')).toBeVisible();
  await add('Four');
  await expect(page.getByText('You’ve filled your 3 free projects')).toBeVisible();
  await expect(page.getByText(/4 of 3/)).toHaveCount(0);
  await button(page, 'Add project').click();
  await expect(heading(page, 'You’ve filled your 3 free projects')).toBeVisible(); // Upgrade knows why it was opened
});

test('journal: Pro is never told about the limit', async ({ page }) => {
  await journal(page, GIFTS, { paid: true });
  await expect(page.getByText(/free projects/)).toHaveCount(0);
});

test('journal: stitch covers where there is no photo, or it won’t load', async ({ page }) => {
  await journal(page, [...GIFTS, { title: 'Quilt', craft: 'Quilting', photos: 1 }], { paid: true });
  await expect(page.getByTestId('stitch-cover')).toHaveCount(5);
  await page.route('**/test/photos/**', (route) => route.abort());
  await page.reload();
  await expect(page.getByTestId('stitch-cover')).toHaveCount(6);
});

// ---------------------------------------------------------------- person

test('person: everything made for them, down to the last one deleted', async ({ page }) => {
  await journal(page, GIFTS, { paid: true });
  await card(page, 'Tote').click(); // saved as " mom"
  await button(page, 'Made for mom').click();
  await expect(heading(page, 'Made for Mom')).toBeVisible();
  await expect(page.getByText('3 things since 2023')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^\d{4}$/ }).filter({ visible: true })).toHaveText(['2025', '2023']);
  await expect(page.getByRole('button', { name: /made for Sam/ }).filter({ visible: true })).toHaveCount(0);
  await button(page, 'Back').click();
  await expect(heading(page, 'Tote')).toBeVisible();

  await button(page, 'Made for mom').click();
  // Deleting the project this page was opened from must not leave it behind the Back button.
  for (const [title, left] of [['Tote', '2 things since 2023'], ['Lace shawl', '1 thing in 2023'], ['Plant hanger', null]] as const) {
    await card(page, title).click();
    await expect(heading(page, title)).toBeVisible();
    await button(page, 'Delete project').click();
    await expect(dialog(page)).toContainText(`Delete ${title}?`);
    await answer(page, 'Delete');
    if (left) await expect(page.getByText(left)).toBeVisible();
  }
  await expect(page.getByText(/^Nothing here for /)).toBeVisible();
  await button(page, 'Back').click();
  await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
  await expect(card(page, 'Bird pillow')).toBeVisible();
});

test('person: a failed load offers another try', async ({ page }) => {
  await journal(page, GIFTS, { paid: true });
  await card(page, 'Bird pillow').click();
  const works = await broken(page, /rest\/v1\/projects.*made_for=not/, 'GET');
  await button(page, 'Made for Sam').click();
  await expect(page.getByText('Couldn’t load these')).toBeVisible();
  await works();
  await button(page, 'Try again').click();
  await expect(page.getByText('1 thing in 2025')).toBeVisible();
});

// ---------------------------------------------------------------- project page

test('project: photos open whole, and swipe', async ({ page }) => {
  await project(page, [], { photos: 5 });
  await page.getByRole('button', { name: 'Blue scarf, photo 1 of 5' }).or(page.getByLabel('Blue scarf, photo 1 of 5')).first().click();
  const count = page.getByText(/^\d of 5$/).filter({ visible: true });
  await expect(count).toHaveText('1 of 5');
  const viewer = page.getByRole('dialog');
  await page.waitForTimeout(400);
  await viewer.locator('div').evaluateAll((all) => {
    const list = all.find((e) => e.scrollWidth > e.clientWidth * 4)!;
    list.scrollLeft = list.clientWidth;
  });
  await expect(count).toHaveText('2 of 5');
  await button(page, 'Close').click();
  await expect(count).toHaveCount(0);
  await expect(button(page, 'Edit photos')).toBeVisible();
});

test('project: the bar turns solid once the photo is gone', async ({ page }) => {
  await project(page, ['Mala', 'Beta', 'Gamma', 'Delta', 'Eta'].map((brand): Link => [{ ...YARN, brand }, null, 0]), { photos: 1 });
  const title = page.getByText('Blue scarf', { exact: true }).filter({ visible: true });
  const before = await title.count();
  await button(page, 'Delete project').scrollIntoViewIfNeeded();
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 2000);
  await expect(title).toHaveCount(before + 1);
  for (const name of ['Back', 'Share', 'Edit project']) {
    const box = await button(page, name).boundingBox();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  }
  await page.mouse.wheel(0, -4000);
  await expect(title).toHaveCount(before);
});

test('project: materials are named by what tells them apart', async ({ page }) => {
  await project(page, [
    [YARN, '1', 1],
    [{ material_type: 'thread/floss', brand: 'DMC', color_name: 'Navy', color_code: '336', quantity_in_stash: 4, stash_unit: 'cards' }, '3', 3],
    [{ material_type: 'fabric', brand: 'Kona' }, '2', 0], // no unit saved: fabric counts in yards
  ]);
  await expect(heading(page, 'What you used')).toBeVisible();
  await expect(button(page, 'Edit Mala, Teal, 412')).toBeVisible();
  await expect(page.getByText('DMC 336, Navy', { exact: true })).toBeVisible();
  for (const used of ['Used 1 skein', 'Used 3 cards', 'Used 2 yards']) await expect(page.getByText(used, { exact: true })).toBeVisible();

  await button(page, 'Used 3 cards. Change').click();
  await expect(page.getByRole('dialog').getByText('DMC 336, Navy')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('cards', { exact: true })).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Remove DMC 336, Navy from project').click();
  await expect(dialog(page)).toContainText('Remove DMC 336, Navy?');
  await expect(dialog(page)).toContainText('This project used 3 cards from your stash.');
  await answer(page, 'Cancel');
  for (const name of ['Edit photos', 'Add a photo', /^Used 1 skein/]) {
    const target = button(page, name);
    if (await target.count()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('amounts: the editor reads what was saved, and leaves it alone if unchanged', async ({ page }) => {
  const a = await project(page, [[YARN, '150 grams', 1.5], [{ ...YARN, brand: 'Old' }, 'half a ball', null], [{ material_type: 'fabric', brand: 'Kona' }, '150 grams', 0]]);
  const calls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('set_material_use')) calls.push(r.url()); });
  await button(page, 'Used 150 grams. Change').and(page.getByRole('button')).first().waitFor();
  await page.getByRole('button', { name: 'Used 150 grams. Change' }).first().click();
  await expect(input(page, 'Amount')).toHaveValue('150');
  await button(page, 'Save').click();
  await expect(input(page, 'Amount')).toHaveCount(0);

  await button(page, 'Used half a ball. Change').click();
  await expect(page.getByText('You wrote “half a ball” before.')).toBeVisible();
  await expect(input(page, 'Amount')).toHaveValue('');
  await button(page, 'Save').click();
  await expect(input(page, 'Amount')).toHaveCount(0);

  await page.getByRole('button', { name: 'Used 150 grams. Change' }).last().click(); // was yarn once; now fabric
  await expect(input(page, 'Amount')).toHaveValue('');
  await button(page, 'Save').click();
  await expect(input(page, 'Amount')).toHaveCount(0);
  expect(calls).toHaveLength(0);
  expect((await a.uses()).sort()).toEqual(['150 grams', '150 grams', 'half a ball']);
});

test('amounts: says so when the stash can’t count it, or runs short', async ({ page }) => {
  const a = await project(page, [[{ ...YARN, weight_per_skein_grams: null }, null, 0]]);
  await button(page, 'Add amount used').click();
  await button(page, 'grams').click();
  await input(page, 'Amount').fill('50');
  await button(page, 'Save').click();
  await expect(dialog(page)).toContainText('Saved, but your stash count didn’t change');
  await expect(dialog(page)).toContainText('To take this out of your stash, enter it in skeins.');
  await answer(page, 'OK');
  await expect(input(page, 'Amount')).toHaveCount(0);
  expect(await a.stock()).toEqual([8]);

  await button(page, 'Used 50 grams. Change').click();
  await button(page, 'skeins').click();
  await input(page, 'Amount').fill('9');
  await button(page, 'Save').click();
  await expect(dialog(page)).toContainText('It was 1 skein short, so your stash is now at 0.');
  await answer(page, 'OK');
  await expect(button(page, 'Used 9 skeins. Change')).toBeVisible();
});

test('amounts: units and Save can be reached above a keyboard on a small phone', async ({ page }) => {
  await project(page, [[YARN, null, 0]]);
  await button(page, 'Add amount used').click();
  await page.setViewportSize({ width: 320, height: 300 });
  await page.waitForTimeout(400);
  for (const name of ['grams', 'Save']) await expect(button(page, name)).toBeInViewport({ ratio: 0.99 });
  await button(page, 'grams').click();
  await input(page, 'Amount').fill('100');
  await button(page, 'Save').click();
  await expect(page.getByText('Used 100 grams')).toBeVisible();
});

test('amounts: a late reply leaves another sheet alone', async ({ page }) => {
  const a = await project(page, [[YARN, '1', 1], [{ ...YARN, brand: 'Beta' }, '2', 2]]);
  await delay(page, /rpc\/set_material_use/, 'POST', 1500, (n) => n === 1);
  await button(page, 'Used 1 skein. Change').click();
  await input(page, 'Amount').fill('3');
  await button(page, 'Save').click();
  await button(page, 'Close').click();
  await button(page, 'Used 2 skeins. Change').click();
  await input(page, 'Amount').fill('7');
  await expect(page.getByText('Used 3 skeins')).toBeAttached({ timeout: 5000 });
  await expect(input(page, 'Amount')).toHaveValue('7');
  await button(page, 'Save').click();
  await expect(page.getByText('Used 7 skeins')).toBeVisible();
  expect((await a.uses()).sort()).toEqual(['3', '7']);
});

test('project: an old reply never replaces a newer one', async ({ page }) => {
  const a = await project(page, [[YARN, '1', 1]]);
  await expect(page.getByText('Used 1 skein')).toBeVisible();
  await delay(page, /rest\/v1\/project_materials/, 'GET', 2000, (n) => n === 1);
  for (const amount of ['2', '4']) {
    await button(page, /^Used .* Change$/).click();
    await input(page, 'Amount').fill(amount);
    await button(page, 'Save').click();
    await expect(page.getByText(`Used ${amount} skeins`)).toBeVisible();
  }
  await page.waitForTimeout(2500);
  await expect(page.getByText('Used 4 skeins')).toBeVisible();
  expect(await a.uses()).toEqual(['4']);
});

test('project: materials that won’t load are not an empty list', async ({ page }) => {
  await journal(page, [{ title: 'Blue scarf', done: '2026-01-01' }]);
  const works = await broken(page, /rest\/v1\/project_materials/, 'GET');
  await card(page, 'Blue scarf').click();
  await expect(page.getByText('Couldn’t load your materials')).toBeVisible();
  await expect(page.getByText(/^Log the yarn/)).toHaveCount(0);
  await works();
  await button(page, 'Try again').click();
  await expect(page.getByText(/^Log the yarn/)).toBeVisible();
  await expect(button(page, 'Add what you used')).toBeVisible();
});

test('removing: says where it stays, and can be repeated after a lost reply', async ({ page }) => {
  const a = await project(page, [[{ ...YARN, brand: 'Ghost', quantity_in_stash: null }, null, 0], [YARN, '2', null]]); // the second as v1.0.0 saved it
  await button(page, /^Remove Ghost/).click();
  await expect(dialog(page)).toContainText('It stays under “All” on the Stash tab.');
  await answer(page, 'Remove');
  await expect(button(page, /^Remove Ghost/)).toHaveCount(0);

  await loseReply(page, /rpc\/remove_material_use/);
  await button(page, /^Remove Mala/).click();
  await expect(dialog(page)).toContainText('This project may have used 2 skeins');
  await answer(page, 'Remove and put it back');
  await expect(dialog(page)).toContainText('Couldn’t remove it');
  await answer(page, 'OK');
  await expect(button(page, /^Remove Mala/)).toHaveCount(0); // the refresh shows it did go through
  expect(await a.stock()).toEqual([null, 10]);
});

test('deleting: puts materials back once, even after a lost reply, and removes the photos', async ({ page }) => {
  const a = await project(page, [[YARN, '2', 2]], { photos: 3 });
  const files = async () => (await sql(page, `select id from storage.objects where owner = '${a.id}'`)).length;
  expect(await files()).toBe(3);
  await loseReply(page, /rpc\/delete_project/);
  await button(page, 'Delete project').click();
  await expect(dialog(page)).toContainText('Delete Blue scarf?');
  await expect(dialog(page)).toContainText('Its 3 photos and notes will be gone for good.');
  await expect(dialog(page).getByRole('button')).toHaveText(['Cancel', 'Delete and put materials back', 'Delete only']);
  await answer(page, 'Delete and put materials back');
  await expect(dialog(page)).toContainText('Couldn’t delete the project');
  await answer(page, 'OK');
  await button(page, 'Delete project').click();
  await answer(page, 'Delete and put materials back');
  await expect(page.getByText('What have you made?')).toBeVisible();
  expect([await a.projects(), await a.stock()]).toEqual([0, [10]]);
  await expect.poll(files).toBe(0);
});

test('deleting: nothing else can be tapped, or left, until it is done', async ({ page }) => {
  const a = await project(page, [], {});
  await delay(page, /rpc\/delete_project/, 'POST', 1500);
  await button(page, 'Delete project').click();
  await expect(dialog(page).getByRole('button')).toHaveText(['Cancel', 'Delete']);
  await answer(page, 'Delete');
  await expect(page.getByText('Deleting…')).toBeVisible();
  const back = (await button(page, 'Back').boundingBox())!;
  await page.mouse.click(back.x + 20, back.y + 20);
  await expect(page.getByText('Deleting…')).toBeVisible();
  await expect(page.getByText('What have you made?')).toBeVisible();
  expect(await a.projects()).toBe(0);
});

test('project: sharing keeps the Public label in step', async ({ page }) => {
  await project(page);
  await button(page, 'Share').click();
  await answer(page, 'Cancel');
  await expect(page.getByText('Public', { exact: true })).toHaveCount(0);
  await button(page, 'Share').click();
  await answer(page, 'Make public');
  await expect(page.getByText('Public', { exact: true })).toBeVisible();
});

// ---------------------------------------------------------------- pictures, for looking at

for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
  test(`pictures ${width}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height });
    const shot = async (name: string) => { await page.waitForTimeout(450); await page.screenshot({ path: `e2e/shots/${name}-${width}.png` }); };
    const crafts: Row[] = [
      { title: 'Sunday cardigan', craft: 'Knitting', person: 'Mom', done: '2026-11-20' },
      { title: 'Granny square blanket', craft: 'Crochet', person: 'Grandpa Lou', done: '2026-10-02', photos: 9 },
      { title: 'Bird pillow', craft: 'Needlepoint', person: 'Priya', status: 'in_progress', done: '2026-09-10' },
      { title: 'Baby blanket', craft: 'Crochet', person: 'Mom', done: '2026-08-01' },
      { title: 'Log cabin quilt for the guest room', craft: 'Quilting', done: '2026-06-10' },
      { title: 'Dahlia hoop', craft: 'Embroidery', person: 'mom', done: '2026-05-10' },
      { title: 'Speckled mugs', craft: 'Ceramics', person: 'Alexandria and the twins', done: '2025-12-12' },
      { title: 'Striped socks', craft: 'Knitting', person: 'Mom', done: '2025-02-10', photos: 3 },
      { title: 'Market tote', craft: 'Sewing', person: 'Mom', done: '2023-04-10', photos: 1 },
    ];
    const a = await journal(page, crafts);
    await shot('journal-top');
    const wheel = async (y: number) => { await page.mouse.move(width / 2, height * 0.6); await page.mouse.wheel(0, y); };
    for (const n of [2, 3]) { await wheel(height * 0.62); await shot(`journal-scroll${n}`); }
    await wheel(5000);
    await shot('journal-end');
    await wheel(-9000);
    await button(page, /^Made for\W*$/).click();
    await shot('journal-people');
    await button(page, 'Close').click();

    const [p] = await sql(page, `update projects set technique_notes = 'Went up a needle size for the border.', hours_logged = 42 where user_id = '${a.id}' and title = 'Striped socks' returning id`);
    const materials: [string, string | null][] = [
      [`'yarn', 'Malabrigo', 'Rios', 'Azules', '856', 6, 'skeins', true`, '1'], [`'thread/floss', 'DMC', null, 'Navy', '336', 4, 'cards', false`, '2'],
      [`'thread/floss', 'DMC', null, 'Christmas Red', '321', null, null, false`, null], [`'needle', 'Clover', null, null, null, null, null, false`, null],
    ];
    for (const [m, used] of materials) {
      const [made] = await sql(page, `insert into materials (user_id, material_type, brand, name, color_name, color_code, quantity_in_stash, stash_unit, is_favorited) values ('${a.id}', ${m}) returning id`);
      await sql(page, `insert into project_materials (project_id, material_id, quantity_used, stash_deducted) values ('${p.id}', '${made.id}', ${quote(used)}, ${used ?? 0}) returning id`);
    }
    const open = async (title: string) => { await input(page, 'Search projects or people').fill(title); await card(page, title).click(); await expect(button(page, 'Delete project')).toBeVisible(); };
    await open('Striped socks');
    await shot('project-photo');
    await page.getByLabel('Striped socks, photo 1 of 3').first().click();
    await shot('project-viewer');
    await button(page, 'Close').click();
    await page.waitForTimeout(500);
    await wheel(height * 0.7);
    await shot('project-solid');
    await wheel(5000);
    await shot('project-end');
    await button(page, 'Used 1 skein. Change').click();
    await shot('project-amount');
    await page.setViewportSize({ width, height: Math.round(height * 0.53) });
    await shot('project-amount-keyboard');
    await page.setViewportSize({ width, height });
    await button(page, 'Close').click();
    await wheel(-9000);
    await button(page, 'Made for Mom').click();
    await expect(page.getByText('5 things since 2023')).toBeVisible();
    await shot('person-top');
    await wheel(5000);
    await shot('person-end');
    await button(page, 'Back').click();
    await button(page, 'Back').click();
    for (const [title, name] of [['Sunday cardigan', 'knit'], ['Bird pillow', 'cross'], ['Log cabin', 'woven'], ['Speckled mugs', 'shells'], ['Dahlia hoop', 'daisies']]) {
      await input(page, 'Search projects or people').fill(title);
      await page.getByRole('button', { name: new RegExp(`^${title}.*\\d{4}$`) }).click();
      await expect(button(page, 'Add a photo')).toBeVisible();
      await shot(`project-empty-${name}`);
      await button(page, 'Back').click();
    }
  });
}
