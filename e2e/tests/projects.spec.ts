import type { Page, Route } from '@playwright/test';
import { test, start, expect, sql } from '../fixtures';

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
  await answer(page, 'Your project wasn’t saved', 'OK');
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
  await expect(page.getByText('Project saved')).toBeVisible();
  const [p, ...others] = await projects(page, a.id);
  expect(others).toEqual([]);
  expect(p).toMatchObject({
    title: 'Tea cosy', status: 'completed', made_for: 'Gran', hours: 4.5, is_shareable: true, started: day(-3), finished: day(),
    pattern_name: 'Cosy One', technique_notes: 'Blocked wet',
  });
  expect(p.craft_type_id).toBeTruthy();
  expect((await photoRows(page, a.id)).map((r) => [r.is_cover, r.sort_order])).toEqual([[true, 0], [false, 1], [false, 2]]);
  expect(await files(page, a.id)).toBe(3);
  await button(page, 'Done').click();
  await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
  await expect(native(page, 'Discard changes?')).toHaveCount(0);
  await expect(page.getByText('Tea cosy')).toBeVisible();
});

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

for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) {
  test(`pictures: forms at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const shot = async (n: string) => { await page.waitForTimeout(450); await page.screenshot({ path: `e2e/shots/forms-${w}-${n}.png` }); };
    await start(page);
    await button(page, /Add your first project|Start your first project/).click();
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
    await button(page, 'Save project').click();
    await expect(page.getByText('Project saved')).toBeVisible();
    await shot('saved');
  });
}
