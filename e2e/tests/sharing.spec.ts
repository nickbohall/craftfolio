import { test, start, expect, sql } from '../fixtures';

const shares = (page: any) => page.evaluate(() => JSON.stringify((window as any).__shares ?? []));

test('a free account can share, and sharing makes the project public first', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const isPublic = async () => (await sql(page, `select id, is_shareable from projects where user_id = '${a.id}'`))[0];
  await page.getByText('Granny square blanket').click();

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect((await isPublic()).is_shareable).toBe(false);
  expect(await shares(page)).toBe('[]');

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make public' }).click();
  await expect(page.getByText('Public', { exact: true })).toBeVisible();
  const row = await isPublic();
  expect(row.is_shareable).toBe(true);
  await expect.poll(() => shares(page)).toContain(`/p/${row.id}`);

  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('tab', { name: /profile/i }).click();
  await page.getByRole('button', { name: 'Share my portfolio' }).click();
  await expect.poll(() => shares(page)).toContain('getcraftfolio.com/u/');
  expect(await isPublic()).toBeTruthy(); // counting must not change anything
});

test('renaming yourself keeps your portfolio link', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  const [before] = await sql(page, `select portfolio_slug from users where id = '${a.id}'`);
  await page.getByRole('tab', { name: /profile/i }).click();
  await page.getByText('Robin Tester').click();
  const input = page.getByPlaceholder('Display name');
  await input.fill('Robin Renamed');
  await input.press('Enter');
  await expect(page.getByText('Robin Renamed')).toBeVisible();
  const [after] = await sql(page, `select display_name, portfolio_slug from users where id = '${a.id}'`);
  expect(after).toEqual({ display_name: 'Robin Renamed', portfolio_slug: before.portfolio_slug });
});
