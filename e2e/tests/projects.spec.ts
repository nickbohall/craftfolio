import type { Page, Route } from '@playwright/test';
import { test, start, expect, sql, control } from '../fixtures';

const REST = '**/rest/v1/';

// Icons drawn from a font can put an odd character in front of a button's text.
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name: typeof name === 'string' ? new RegExp(`^\\W*${name}$`) : name }).filter({ visible: true });
const field = (page: Page, label: string) => page.getByRole('textbox', { name: label, exact: true }).filter({ visible: true });
const native = (page: Page, title: string) => page.locator(`[data-testid^=native-][aria-label="${title}"]`);
const projects = (page: Page, userId: string) => sql(page, `select id, title, status, made_for, hours_logged::float as hours, is_shareable, craft_type_id,
  date_started::text as started, date_completed::text as finished, pattern_name, technique_notes from projects where user_id = '${userId}'`);
const photoRows = (page: Page, userId: string) => sql(page, `select storage_url as url, is_cover, sort_order from project_photos
  where project_id in (select id from projects where user_id = '${userId}') order by sort_order`);
const files = async (page: Page, userId: string) => (await sql(page, `select name from storage.objects where owner = '${userId}'`)).length;
const day = (offset = 0) => { const d = new Date(Date.now() + offset * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Makes matching calls to the local backend fail until the returned function is called. */
async function fail(page: Page, path: string, methods: string[], only: (n: number) => boolean = () => true) {
  let n = 0;
  const handler = (r: Route) => (methods.includes(r.request().method()) && only(++n) ? r.abort() : r.fallback());
  await page.route(path, handler);
  return () => page.unroute(path, handler);
}
/** The server does the work, but the phone never hears back. */
async function loseReply(page: Page, path: string, method: string, times = 1) {
  let n = 0;
  await page.route(path, async (r) => {
    if (r.request().method() !== method || n++ >= times) return r.fallback();
    await r.fetch();
    await r.abort();
  });
}
/** Bodies sent with this method from now on. */
function sent(page: Page, method: string, path: string) {
  const bodies: any[] = [];
  page.on('request', (r) => { if (r.method() === method && r.url().includes(path)) bodies.push(r.postDataJSON()); });
  return bodies;
}
/** From the empty journal to the details form, with this many photos. */
async function newProject(page: Page, photos: number) {
  await button(page, /Add your first project|Start your first project|Add project/).click();
  if (photos) {
    await page.evaluate((count) => { (window as any).__picker = { count }; }, photos);
    await button(page, 'Choose from library').click();
    await button(page, 'Next').click();
  } else await button(page, 'No photos yet').click();
  await expect(page.getByRole('heading', { name: 'About this project' })).toBeVisible();
}
const saved = (page: Page) => expect(button(page, 'See it in my journal')).toBeVisible({ timeout: 15_000 });
async function answer(page: Page, title: string, choice: string) {
  await native(page, title).getByRole('button', { name: choice, exact: true }).click();
  await expect(native(page, title)).toHaveCount(0);
}
async function openProject(page: Page, to: 'Edit project' | 'Edit photos') {
  await page.getByText('Granny square blanket').click();
  await button(page, to).click();
  await expect(page.getByRole('heading', { name: to })).toBeVisible();
}
async function pickDay(page: Page, label: string, value?: string) {
  await button(page, new RegExp(`^${label}: `)).click();
  if (value) await page.getByLabel('Date picker').fill(value);
  await button(page, 'Done').click();
  await expect(page.getByRole('dialog')).toHaveCount(0); // it slides away
}
async function addPhotos(page: Page, count: number) {
  await page.evaluate((c) => { (window as any).__picker = { count: c }; }, count);
  await button(page, 'Add photos').click();
  await answer(page, 'Options', 'Choose from library');
}
const detail = (page: Page) => button(page, 'Delete project');

test('create a project from photos to materials, through failures', async ({ page }) => {
  const a = await start(page);
  await button(page, /Add your first project|Start your first project/).click();
  await page.evaluate(() => { (window as any).__picker = { count: 3 }; });
  await button(page, 'Choose from library').click();
  await button(page, 'Next').click();
  // Back from the details, the photos are kept and still protected.
  await button(page, 'Cancel').click();
  await expect(button(page, /^(Cover photo|Photo), \d of 3$/)).toHaveCount(3);
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Keep editing');
  await button(page, 'Next').click();

  await button(page, 'Save project').click();
  await expect(page.getByText('Give your project a title.')).toBeInViewport();
  await field(page, 'Title').fill('Tea cosy');
  await field(page, 'Made for').fill('Gran');

  // A craft that can't be added keeps the sheet and the text.
  const craftsWork = await fail(page, '**/rest/v1/craft_types*', ['POST']);
  await button(page, 'Craft: not set').click();
  const own = page.getByLabel('Not in the list? Add your own');
  await expect(own).toHaveAttribute('maxlength', '40');
  await own.fill('Nalbinding');
  await button(page, 'Add').click();
  await expect(page.getByText(/That craft wasn’t added/)).toBeVisible();
  await expect(own).toHaveValue('Nalbinding');
  await craftsWork();
  await button(page, 'Add').click();
  await expect(button(page, 'Craft: Nalbinding')).toBeVisible();

  // Done without scrolling the wheel means today, and a finish date finishes the project.
  await pickDay(page, 'Finished');
  await expect(page.getByText(/Marked finished/)).toBeVisible();
  await pickDay(page, 'Started', day(-3));

  for (const bad of ['2h30', 'abc', '-5']) {
    await field(page, 'Hours spent').fill(bad);
    await button(page, 'Save project').click();
    await expect(page.getByText('Use a number of hours, like 4.5.')).toBeInViewport();
  }
  await field(page, 'Hours spent').fill('4,5');
  await field(page, 'Pattern name').fill('Cosy One');
  await field(page, 'Notes').fill('Blocked wet');
  await page.getByRole('switch').click();
  await expect(page.getByText(/Anyone with the link can see/)).toBeVisible();

  // One upload fails: nothing is left behind, and leaving still asks first.
  const uploadsWork = await fail(page, '**/storage/v1/object/project-photos/**', ['POST'], (n) => n === 2);
  await button(page, 'Save project').click();
  await answer(page, '1 of 3 photos didn’t upload', 'Not now');
  expect([await projects(page, a.id), await files(page, a.id)]).toEqual([[], 0]);
  await uploadsWork();
  // Then the photo rows fail.
  const rowsWork = await fail(page, '**/rest/v1/project_photos*', ['POST']);
  await button(page, 'Save project').click();
  await answer(page, 'Your project wasn’t saved', 'OK');
  expect([await projects(page, a.id), await files(page, a.id)]).toEqual([[], 0]);
  await rowsWork();
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Keep editing');

  await button(page, 'Save project').dblclick();
  await expect(page.getByText('It’s in your journal now.')).toBeVisible();
  await expect(page.getByLabel('Made for Gran', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Cover photo of Tea cosy')).toBeVisible();
  const [p, ...others] = await projects(page, a.id);
  expect(others).toEqual([]);
  expect(p).toMatchObject({
    title: 'Tea cosy', status: 'completed', made_for: 'Gran', hours: 4.5, is_shareable: true, started: day(-3), finished: day(),
    pattern_name: 'Cosy One', technique_notes: 'Blocked wet',
  });
  expect(p.craft_type_id).toBeTruthy();
  expect((await photoRows(page, a.id)).map((r) => [r.is_cover, r.sort_order])).toEqual([[true, 0], [false, 1], [false, 2]]);
  expect(await files(page, a.id)).toBe(3);
  await button(page, 'See it in my journal').click();
  await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
  await expect(native(page, 'Discard changes?')).toHaveCount(0);
  await expect(page.getByText('Tea cosy')).toBeVisible();
});

test('finished: asks for the day once, and "not sure" is an answer', async ({ page }) => {
  const a = await start(page);
  await newProject(page, 0);
  const question = page.getByText('When did you finish it?');
  await field(page, 'Title').fill('Old scarf');
  await expect(question).toHaveCount(0);
  await button(page, 'Finished').click();
  await expect(question).toBeVisible();
  await button(page, 'Paused').click();
  await expect(question).toHaveCount(0);

  await button(page, 'Finished').click();
  await button(page, 'Pick a day').click();
  await page.getByLabel('Date picker').fill('2019-12-24');
  await button(page, 'Done').click();
  await expect(button(page, 'Finished: Dec 24, 2019')).toBeVisible();
  await expect(question).toHaveCount(0);
  await button(page, 'Clear Finished').click();
  // The status was their own choice, so it stays.
  await expect(button(page, 'Finished')).toHaveCSS('background-color', 'rgb(95, 75, 139)');
  await button(page, 'Finished').click();
  await button(page, 'Today').click();
  await expect(button(page, /^Finished: \w+ \d/)).toBeVisible();
  await button(page, 'Clear Finished').click();

  await button(page, 'Finished').click();
  await button(page, 'Not sure').click();
  await expect(question).toHaveCount(0);
  await button(page, 'Paused').click();
  await button(page, 'Finished').click();
  await expect(question).toHaveCount(0);
  await button(page, 'Save project').click();
  await saved(page);
  expect(await projects(page, a.id)).toMatchObject([{ status: 'completed', finished: null }]);
  // No photo and no recipient: the mascot, and no empty tag.
  await expect(page.getByLabel(/^Cover photo of/)).toHaveCount(0);
  await expect(page.getByLabel(/^Made for/).filter({ visible: true })).toHaveCount(0);
});

test('made for: suggests people used before and keeps one spelling', async ({ page }) => {
  const a = await start(page);
  await sql(page, `insert into projects (user_id, title, made_for) select '${a.id}', 'P' || n, name from (values
    (1,'Mom'),(2,'Mom'),(3,'mom '),(4,'Molly'),(5,'Molly'),(6,'Priya'),(7,'Sam'),(8,'Jess'),(9,'Lou'),(10,'Zed'),(11,null)) as v(n, name) returning id`);
  // Someone else's public project must not lend its names.
  const other = await control(page, 'user');
  await sql(page, `insert into projects (user_id, title, made_for, is_shareable) values ('${other.id}', 'X', 'Aaron Stranger', true) returning id`);
  await page.reload();
  await page.getByText('P11', { exact: true }).click();
  await button(page, 'Edit project').click();
  const list = page.getByLabel('People you’ve made things for').getByRole('button');
  await expect(list).toHaveText(['Mom', 'Molly', 'Jess', 'Lou', 'Priya', 'Sam']);
  await field(page, 'Made for').fill(' mO');
  await expect(list).toHaveText(['Mom', 'Molly']);
  await list.filter({ hasText: 'Molly' }).click();
  await expect(field(page, 'Made for')).toHaveValue('Molly');
  await expect(list).toHaveCount(0);
  await field(page, 'Made for').fill('MOM ');
  await expect(list).toHaveCount(0);
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect((await projects(page, a.id)).find((p) => p.title === 'P11').made_for).toBe('Mom');

  // Someone new is kept as typed, and a name used only here can be respelled.
  for (const name of ['aunt May', 'Aunt May']) {
    await button(page, 'Edit project').click();
    await field(page, 'Made for').fill(name);
    await button(page, 'Save').click();
    await expect(detail(page)).toBeVisible();
    expect((await projects(page, a.id)).find((p) => p.title === 'P11').made_for).toBe(name);
  }
});

test('made for: a failed load of people changes nothing', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  await page.getByText('Granny square blanket').click();
  await expect(detail(page)).toBeVisible();
  await page.route(`${REST}projects*`, (r) => (r.request().url().includes('not.is.null') ? r.abort() : r.fallback()));
  await button(page, 'Edit project').click();
  await field(page, 'Made for').fill('MOM');
  await expect(page.getByLabel('People you’ve made things for')).toHaveCount(0);
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect((await projects(page, a.id))[0].made_for).toBe('MOM');
});

test('edit: sends only what changed, so newer changes elsewhere survive', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  await sql(page, `update projects set is_shareable = true where user_id = '${a.id}' returning id`);
  const patches = sent(page, 'PATCH', '/projects');
  await openProject(page, 'Edit project');
  await expect(field(page, 'Title')).toHaveValue('Granny square blanket');
  await sql(page, `update projects set is_shareable = false, technique_notes = 'Newer notes', hours_logged = 50 where user_id = '${a.id}' returning id`);
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect(patches).toEqual([]);

  await button(page, 'Edit project').click();
  await expect(field(page, 'Notes')).toHaveValue('Newer notes');
  await sql(page, `update projects set technique_notes = 'Newest notes' where user_id = '${a.id}' returning id`);
  await field(page, 'Title').fill('Blanket');
  // The reply is lost, but the change did arrive.
  await loseReply(page, `${REST}projects*`, 'PATCH');
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  await expect(native(page, 'Your project wasn’t saved')).toHaveCount(0);
  expect(patches).toEqual([{ title: 'Blanket' }]);
  expect(await projects(page, a.id)).toMatchObject([{ title: 'Blanket', is_shareable: false, technique_notes: 'Newest notes', hours: 50 }]);
});

for (const path of ['projects', 'project_photos']) {
  test(`create: a lost reply from ${path} still counts as saved`, async ({ page }) => {
    const a = await start(page);
    await newProject(page, 2);
    await field(page, 'Title').fill('Half');
    await loseReply(page, `${REST}${path}*`, 'POST');
    await button(page, 'Save project').click();
    await saved(page);
    expect([(await projects(page, a.id)).length, (await photoRows(page, a.id)).length, await files(page, a.id)]).toEqual([1, 2, 2]);
  });
}

test('create: when a try can’t be checked or undone, it says so and keeps the photo files', async ({ page }) => {
  const a = await start(page);
  await newProject(page, 2);
  await field(page, 'Title').fill('Half');
  // Everything after the first photo rows is lost: reading back and undoing.
  await loseReply(page, `${REST}project_photos*`, 'POST');
  let cut = true;
  await page.route(`${REST}projects*`, (r) => (cut && ['GET', 'DELETE'].includes(r.request().method()) ? r.abort() : r.fallback()));
  const state = async () => [(await projects(page, a.id)).length, (await photoRows(page, a.id)).length, await files(page, a.id)];
  for (let i = 0; i < 2; i++) {
    await button(page, 'Save project').click();
    await expect(native(page, 'Your project may have been saved')).toContainText('If you discard it, we’ll remove the project', { timeout: 15_000 });
    await answer(page, 'Your project may have been saved', 'OK');
    expect(await state()).toEqual([1, 2, 2]);
  }
  // Discard can't undo it either: still true, still whole.
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Discard');
  await answer(page, 'Your project may have been saved', 'OK');
  expect(await state()).toEqual([1, 2, 2]);

  // The same again, but the connection is back by the time they discard: nothing is left.
  await sql(page, `delete from projects where user_id = '${a.id}' returning id`);
  await sql(page, `delete from storage.objects where owner = '${a.id}' returning id`);
  await button(page, 'Next').click();
  await field(page, 'Title').fill('Half');
  await loseReply(page, `${REST}project_photos*`, 'POST');
  await button(page, 'Save project').click();
  await answer(page, 'Your project may have been saved', 'OK');
  expect(await state()).toEqual([1, 2, 2]);
  cut = false;
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Discard');
  await expect.poll(state).toEqual([0, 0, 0]);

  // And when they tap Save again instead: one project, whole.
  await button(page, 'Next').click();
  await field(page, 'Title').fill('Whole');
  cut = true;
  await loseReply(page, `${REST}project_photos*`, 'POST');
  await button(page, 'Save project').click();
  await answer(page, 'Your project may have been saved', 'OK');
  cut = false;
  await button(page, 'Save project').click();
  await saved(page);
  expect(await state()).toEqual([1, 2, 2]);
});

test('create: an upload whose reply was lost isn’t stored twice', async ({ page }) => {
  const a = await start(page);
  await newProject(page, 2);
  await field(page, 'Title').fill('Up');
  await loseReply(page, '**/storage/v1/object/project-photos/**', 'POST');
  await button(page, 'Save project').click();
  await answer(page, '1 of 2 photos didn’t upload', 'Not now');
  expect([await projects(page, a.id), await files(page, a.id)]).toEqual([[], 0]);
  await button(page, 'Save project').click();
  await saved(page);
  expect([(await photoRows(page, a.id)).length, await files(page, a.id)]).toEqual([2, 2]);
});

test('a craft that is already there is picked, not refused', async ({ page }) => {
  await start(page, { projects: 1 });
  await openProject(page, 'Edit project');
  await button(page, /^Craft: /).click();
  await loseReply(page, `${REST}craft_types*`, 'POST');
  await page.getByLabel('Not in the list? Add your own').fill('Nalbinding');
  await button(page, 'Add').click();
  await expect(page.getByText(/That craft wasn’t added/)).toBeVisible();
  await button(page, 'Add').click();
  await expect(button(page, 'Craft: Nalbinding')).toBeVisible();
});

test('after saving: add what you used, then the journal', async ({ page }) => {
  const a = await start(page);
  await newProject(page, 1);
  await field(page, 'Title').fill('Bluebird');
  await field(page, 'Made for').fill('Mom');
  await button(page, 'Save project').click();
  await saved(page);
  await button(page, 'Add what you used').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  await sql(page, `with m as (insert into materials (user_id, material_type, brand, color_name, color_code) values
    ('${a.id}', 'thread/floss', 'DMC', 'Navy', '336'), ('${a.id}', 'yarn', 'Malabrigo', 'Teal', null), ('${a.id}', 'hook', 'Clover', null, null) returning id)
    insert into project_materials (project_id, material_id) select p.id, m.id from m, projects p where p.user_id = '${a.id}' returning id`);
  await button(page, 'Cancel').click();
  await expect(page.getByText('DMC 336, Navy')).toBeVisible();
  await expect(page.getByText('Malabrigo, Teal')).toBeVisible();
  for (const label of ['Thread or floss', 'Yarn', 'Needle or hook']) await expect(page.getByText(label, { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(button(page, 'Add another')).toBeVisible();
  await button(page, 'Done').click();
  await expect(page.getByRole('tab', { name: /journal/i })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Bluebird')).toBeVisible();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`after saving: the tag's swing with motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await start(page);
    await newProject(page, 1);
    await field(page, 'Title').fill('Bluebird');
    await field(page, 'Made for').fill('Mom');
    await page.evaluate(() => {
      const seen: number[] = ((window as any).__angles = []);
      const look = () => {
        const tag = document.querySelector('[data-testid=saved-tag]');
        if (tag) seen.push(Number(/rotate\(([-\d.e]+)deg/.exec((tag as HTMLElement).style.transform)?.[1] ?? 0));
        requestAnimationFrame(look);
      };
      look();
    });
    await button(page, 'Save project').click();
    await saved(page);
    await page.waitForTimeout(1200);
    const angles: number[] = await page.evaluate(() => (window as any).__angles);
    expect(angles.length).toBeGreaterThan(5);
    expect(angles.at(-1)).toBeCloseTo(0);
    if (reducedMotion === 'reduce') expect(angles.every((v) => v === 0)).toBe(true);
    else expect(Math.max(...angles)).toBeGreaterThan(3);
  });
}

for (const timezoneId of ['Asia/Tokyo', 'America/Denver', 'Pacific/Auckland']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });
    test('dates keep their day', async ({ page }) => {
      const a = await start(page, { projects: 1 });
      await openProject(page, 'Edit project');
      await expect(button(page, 'Started: Sep 1, 2026')).toBeVisible();
      await field(page, 'Title').fill('Renamed');
      await button(page, 'Save').click();
      await expect(detail(page)).toBeVisible();
      expect((await projects(page, a.id))[0]).toMatchObject({ title: 'Renamed', started: '2026-09-01', finished: '2026-11-14' });
      await button(page, 'Edit project').click();
      await pickDay(page, 'Started', '2026-06-10');
      await button(page, 'Save').click();
      await expect(detail(page)).toBeVisible();
      expect((await projects(page, a.id))[0].started).toBe('2026-06-10');
    });
  });
}

test('edit: nothing is wiped when loading fails, and dates and hours are checked', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const [before] = await projects(page, a.id);
  await page.getByText('Granny square blanket').click();
  await expect(detail(page)).toBeVisible();
  const projectLoads = await fail(page, '**/rest/v1/projects*', ['GET']);
  await fail(page, '**/rest/v1/craft_types*', ['GET']);
  await button(page, 'Edit project').click();
  await expect(button(page, 'Try again')).toBeVisible({ timeout: 15_000 });
  await expect(button(page, 'Save')).toHaveCount(0);
  await projectLoads();
  await button(page, 'Try again').click();

  // The craft list is still failing, but this project's craft is known and kept.
  await expect(button(page, 'Craft: Crochet')).toBeVisible();
  await pickDay(page, 'Finished', '2026-08-01');
  await expect(page.getByText('This is before the day you started.')).toBeVisible();
  await button(page, 'Save').click();
  await expect(page.getByText('This is before the day you started.')).toBeInViewport();
  await button(page, 'Clear Finished').click();
  await field(page, 'Hours spent').fill('1,200');
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect((await projects(page, a.id))[0]).toEqual({ ...before, finished: null, hours: 1200 });
});

test('edit: leaving asks only when something changed, also after a failed save', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  await sql(page, `update projects set craft_type_id = null, date_completed = null where user_id = '${a.id}' returning id`);
  await sql(page, `update project_photos set is_cover = (sort_order = 2) where project_id in (select id from projects where user_id = '${a.id}') returning id`);
  await openProject(page, 'Edit project');
  await expect(field(page, 'Title')).toHaveValue('Granny square blanket');
  await button(page, 'Cancel').click();
  await expect(detail(page)).toBeVisible();
  await button(page, 'Edit photos').click();
  await expect(button(page, 'Cover photo, 1 of 3')).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(detail(page)).toBeVisible();
  await expect(native(page, 'Discard changes?')).toHaveCount(0);

  await button(page, 'Edit project').click();
  await field(page, 'Title').fill('Blanket');
  const savesWork = await fail(page, '**/rest/v1/projects*', ['PATCH']);
  await button(page, 'Save').click();
  await answer(page, 'Your project wasn’t saved', 'OK');
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Keep editing');
  await savesWork();

  // During a slow save you can't leave, and afterwards it goes back exactly one screen.
  await page.route('**/rest/v1/projects*', async (r) => {
    if (r.request().method() === 'PATCH') await new Promise((f) => setTimeout(f, 1200));
    await r.fallback();
  });
  await button(page, 'Save').click();
  await expect(button(page, 'Saving…')).toBeDisabled();
  await expect(button(page, 'Cancel')).toBeDisabled();
  await expect(detail(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(detail(page)).toBeVisible();
  expect((await projects(page, a.id))[0].title).toBe('Blanket');
});

test('photos: pick, remove, move and choose the cover', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const [one, two, three] = (await photoRows(page, a.id)).map((r) => r.url);
  await openProject(page, 'Edit photos');
  await button(page, 'Photo, 2 of 3').click();
  await button(page, 'Remove photo').click();
  await button(page, 'Photo, 2 of 2').click(); // used to crash
  await expect(page.getByRole('heading', { name: 'Photo 2 of 2' })).toBeVisible();
  await expect(button(page, 'Move later')).toBeDisabled();
  await button(page, 'Move earlier').click();
  await expect(page.getByRole('heading', { name: 'Cover photo' })).toBeVisible();
  await button(page, 'Move later').click();
  await button(page, 'Make cover').click();
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect(await photoRows(page, a.id)).toEqual([{ url: three, is_cover: true, sort_order: 0 }, { url: one, is_cover: false, sort_order: 1 }]);
  expect(two).toBeTruthy();
  expect(await files(page, a.id)).toBe(2);
});

test('photos: a failed load offers another try', async ({ page }) => {
  await start(page, { projects: 1 });
  await page.getByText('Granny square blanket').click();
  await expect(detail(page)).toBeVisible();
  const works = await fail(page, '**/rest/v1/project_photos*', ['GET']);
  await button(page, 'Edit photos').click();
  await expect(button(page, 'Try again')).toBeVisible({ timeout: 15_000 });
  await expect(button(page, 'Save')).toHaveCount(0);
  await works();
  await button(page, 'Try again').click();
  await expect(button(page, 'Cover photo, 1 of 3')).toBeVisible();
});

test('photos: whatever fails stays pending, with one cover and no duplicates', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const covers = async () => (await photoRows(page, a.id)).filter((r) => r.is_cover).length;
  await openProject(page, 'Edit photos');
  // Replace all three photos; at first no row can be added, so the old ones must stay.
  for (const label of ['Cover photo, 1 of 3', 'Cover photo, 1 of 2', 'Cover photo, 1 of 1']) {
    await button(page, label).click();
    await button(page, 'Remove photo').click();
  }
  await page.evaluate(() => { (window as any).__picker = { count: 3 }; });
  await button(page, 'Choose from library').click();
  const rowsWork = await fail(page, '**/rest/v1/project_photos*', ['POST']);
  await button(page, 'Save').click();
  await expect(native(page, 'Some changes weren’t saved')).toContainText('3 photos weren’t added');
  await answer(page, 'Some changes weren’t saved', 'OK');
  expect([(await photoRows(page, a.id)).length, await covers(), await files(page, a.id)]).toEqual([3, 1, 3]);
  await rowsWork();

  // The photo meant as cover fails to upload: the next saved one takes over.
  const uploadsWork = await fail(page, '**/storage/v1/object/project-photos/**', ['POST'], (n) => n === 1);
  await button(page, 'Save').click();
  await expect(native(page, 'Some changes weren’t saved')).toContainText('One photo wasn’t added');
  await answer(page, 'Some changes weren’t saved', 'OK');
  await expect(button(page, 'Cover photo, 1 of 3, not saved yet')).toBeVisible();
  await expect(button(page, 'Photo, 2 of 3')).toBeVisible();
  expect((await photoRows(page, a.id)).map((r) => r.is_cover)).toEqual([true, false]);
  await uploadsWork();
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Keep editing');

  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect((await photoRows(page, a.id)).map((r) => [r.is_cover, r.sort_order])).toEqual([[true, 0], [false, 1], [false, 2]]);
  expect(await files(page, a.id)).toBe(3);

  // Updates and removals fail: the cover can't move, so the old cover stays.
  await button(page, 'Edit photos').click();
  await button(page, 'Cover photo, 1 of 3').click();
  await button(page, 'Remove photo').click();
  const changesWork = await fail(page, '**/rest/v1/project_photos*', ['PATCH', 'DELETE']);
  await button(page, 'Save').click();
  await answer(page, 'Some changes weren’t saved', 'OK');
  expect([(await photoRows(page, a.id)).length, await covers()]).toEqual([3, 1]);
  await changesWork();
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect([(await photoRows(page, a.id)).length, await covers(), await files(page, a.id)]).toEqual([2, 1, 2]);
});

test('photos: a lost reply can’t add a photo twice', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const count = async () => [(await photoRows(page, a.id)).length, await files(page, a.id)];
  await openProject(page, 'Edit photos');
  await addPhotos(page, 1);
  // Lost, but readable: it counts as added.
  await loseReply(page, `${REST}project_photos*`, 'POST');
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect(await count()).toEqual([4, 4]);

  // Lost, and it can't be read back: the next Save finds it there.
  await button(page, 'Edit photos').click();
  await addPhotos(page, 1);
  await loseReply(page, `${REST}project_photos*`, 'POST');
  let restore = await fail(page, `${REST}project_photos*`, ['GET', 'DELETE']);
  await button(page, 'Save').click();
  await expect(native(page, 'Some changes weren’t saved')).toBeVisible({ timeout: 15_000 });
  await answer(page, 'Some changes weren’t saved', 'OK');
  expect(await count()).toEqual([5, 5]);
  await restore();
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  expect(await count()).toEqual([5, 5]);
  expect((await photoRows(page, a.id)).map((r) => [r.is_cover, r.sort_order])).toEqual([[true, 0], [false, 1], [false, 2], [false, 3], [false, 4]]);

  // The same, but they leave without it: it is taken back out.
  await button(page, 'Edit photos').click();
  await addPhotos(page, 1);
  await loseReply(page, `${REST}project_photos*`, 'POST');
  restore = await fail(page, `${REST}project_photos*`, ['GET']);
  await button(page, 'Save').click();
  await expect(native(page, 'Some changes weren’t saved')).toBeVisible({ timeout: 15_000 });
  await answer(page, 'Some changes weren’t saved', 'OK');
  expect(await count()).toEqual([6, 6]);
  await restore();
  await button(page, 'Cancel').click();
  await answer(page, 'Discard changes?', 'Discard');
  await expect.poll(count).toEqual([5, 5]);
});

test('photos: one deleted on another device is explained, and the rest can be saved', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const [one, two, three] = (await photoRows(page, a.id)).map((r) => r.url);
  await openProject(page, 'Edit photos');
  await addPhotos(page, 1);
  await sql(page, `delete from project_photos where storage_url = '${two}' returning id`);
  await button(page, 'Photo, 2 of 4').click();
  await button(page, 'Make cover').click();
  await button(page, 'Save').click();
  await expect(native(page, 'A photo is no longer there')).toContainText('deleted on another device');
  await answer(page, 'A photo is no longer there', 'OK');
  await expect(button(page, /^(Cover photo|Photo), \d of 3$/)).toHaveCount(3);
  await button(page, 'Photo, 2 of 3').click();
  await button(page, 'Make cover').click();
  await button(page, 'Save').click();
  await expect(detail(page)).toBeVisible();
  const rows = await photoRows(page, a.id);
  expect(rows.map((r) => [r.is_cover, r.sort_order])).toEqual([[true, 0], [false, 1], [false, 2]]);
  expect(rows.slice(0, 2).map((r) => r.url)).toEqual([three, one]);
});

/** Larger text, as set in the phone's settings. */
const largerText = (page: Page) => page.evaluate(() => {
  document.querySelectorAll<HTMLElement>('*').forEach((e) => {
    if (e.dataset.big || (!Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent!.trim()) && !/INPUT|TEXTAREA/.test(e.tagName))) return;
    const { fontSize, lineHeight } = getComputedStyle(e);
    e.dataset.big = '1';
    e.style.fontSize = `${parseFloat(fontSize) * 1.3}px`;
    if (parseFloat(lineHeight)) e.style.lineHeight = `${parseFloat(lineHeight) * 1.3}px`;
  });
});
/** Buttons and text that stick out sideways, other than in a row that scrolls. */
const sticksOut = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[role=button],[role=heading],input,textarea')).filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && !e.closest('[aria-label^="People you"]') && (r.left < -1 || r.right > innerWidth + 1);
}).map((e) => e.getAttribute('aria-label') ?? e.innerText));

for (const [name, h, big] of [['keyboard', 300, false], ['bigtext', 568, true]] as const) {
  test(`small screens: forms with ${name} at 320`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const a = await start(page);
    await sql(page, `insert into projects (user_id, title, made_for) values ('${a.id}', 'P1', 'Mom'), ('${a.id}', 'P2', 'Grandmother Wilhelmina') returning id`);
    await page.reload();
    const look = async (n: string) => {
      if (big) await largerText(page);
      await page.waitForTimeout(450);
      await page.screenshot({ path: `e2e/shots/forms-${name}-${n}.png` });
      expect(await sticksOut(page)).toEqual([]);
    };
    await button(page, /Add project/).click();
    await page.setViewportSize({ width: 320, height: h });
    await look('add-photos-empty');
    await page.evaluate(() => { (window as any).__picker = { count: 2 }; });
    await button(page, 'Choose from library').click();
    await look('add-photos');
    await button(page, 'Next').click();
    await expect(field(page, 'Made for')).toBeVisible();
    await look('details-top');
    await field(page, 'Title').fill('Shawl for a very long winter by the sea');
    await field(page, 'Made for').click();
    await look('made-for');
    await button(page, 'Grandmother Wilhelmina').click();
    await button(page, 'Finished').click();
    await button(page, 'Not sure').scrollIntoViewIfNeeded();
    await look('finish');
    await button(page, 'Pick a day').click();
    await look('date');
    await button(page, 'Done').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await button(page, 'Save project').click();
    await saved(page);
    await page.waitForTimeout(700);
    await look('saved');
    await button(page, 'See it in my journal').click();
    await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
  });
}

for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) {
  test(`pictures: forms at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const shot = async (n: string) => { await page.waitForTimeout(450); await page.screenshot({ path: `e2e/shots/forms-${w}-${n}.png` }); };
    const a = await start(page);
    await sql(page, `insert into projects (user_id, title, made_for) values ('${a.id}', 'P1', 'Mom'), ('${a.id}', 'P2', 'Grandpa Lou') returning id`);
    await page.reload();
    await button(page, /Add project/).click();
    await shot('add-photos-empty');
    await page.evaluate(() => { (window as any).__picker = { count: 5 }; });
    await button(page, 'Choose from library').click();
    await shot('add-photos');
    await button(page, 'Photo, 3 of 5').click();
    await shot('photo-actions');
    await button(page, 'Close').last().click();
    await button(page, 'Next').click();
    await shot('details-top');
    await button(page, 'Craft: not set').click();
    await shot('craft');
    await button(page, 'Knitting').click();
    await button(page, 'Started: not set').click();
    await shot('date');
    await button(page, 'Done').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await pickDay(page, 'Finished', '2026-01-02');
    await field(page, 'Title').fill('Shawl for a very long winter by the sea');
    await button(page, /^Finished: /).scrollIntoViewIfNeeded();
    await shot('details-dates');
    await field(page, 'Notes').scrollIntoViewIfNeeded();
    await shot('details-more');
    await button(page, 'Save project').scrollIntoViewIfNeeded();
    await shot('details-end');
    await button(page, 'Clear Finished').click();
    await button(page, 'Mom').click();
    await button(page, 'Finished').click();
    await button(page, 'Not sure').scrollIntoViewIfNeeded();
    await shot('finish');
    await button(page, 'Save project').click();
    await saved(page);
    await page.waitForTimeout(700);
    await shot('saved');
    await sql(page, `with m as (insert into materials (user_id, material_type, brand, name, color_name, color_code) values
      ('${a.id}', 'thread/floss', 'DMC', null, 'Navy', '336'), ('${a.id}', 'yarn', 'Malabrigo', 'Rios', 'Teal Feather', null) returning id)
      insert into project_materials (project_id, material_id) select p.id, m.id from m, projects p where p.user_id = '${a.id}' and p.title like 'Shawl%' returning id`);
    await button(page, 'Add what you used').click();
    await button(page, 'Cancel').click();
    await expect(button(page, 'Add another')).toBeVisible();
    await shot('used');
    await button(page, 'See it in my journal').click();
    await sql(page, `delete from projects where user_id = '${a.id}' returning id`);
    await page.reload();
    await newProject(page, 0);
    await field(page, 'Title').fill('Bluebird');
    await field(page, 'Made for').fill('Mom');
    await button(page, 'Save project').click();
    await saved(page);
    await page.waitForTimeout(700);
    await shot('saved-no-photo');
  });
}
