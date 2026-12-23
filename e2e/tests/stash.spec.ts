import { test, start, expect, sql } from '../fixtures';

test('changing and removing an amount used keeps the stash right', async ({ page }) => {
  const a = await start(page, { projects: 1 }); // one yarn: 2.5 skeins in stash, linked to the project
  const [m] = await sql(page, `select id from materials where user_id = '${a.id}' and brand = 'Cascade'`);
  await sql(page, `update materials set quantity_in_stash = 8 where id = '${m.id}'`);
  await sql(page, `update project_materials set quantity_used = '2' where material_id = '${m.id}'`); // as app v1.0.0 saved it
  const stash = async () => { const [r] = await sql(page, `select quantity_in_stash as q, stash_status as s from materials where id = '${m.id}'`); return `${Number(r.q)} ${r.s}`; };

  await page.getByText('Granny square blanket').click();
  const use = async (value: string) => {
    await page.getByRole('button', { name: /amount used|^Used .* Change$/i }).click();
    await page.getByLabel('Amount', { exact: true }).fill(value);
    await page.getByRole('button', { name: 'Save' }).click();
  };
  for (const [value, expected] of [['3', '7 in_stash'], ['4', '6 in_stash'], ['1', '9 in_stash'], ['2,5', '7.5 in_stash']]) {
    await use(value);
    await expect.poll(stash).toBe(expected);
    await expect(page.getByRole('button', { name: 'Save' })).toBeHidden();
  }

  await use('50'); // more than the 10 there are: warns, empties, and later returns only what it took
  await expect(page.getByRole('dialog').last()).toContainText('It was 40 skeins short, so your stash is now at 0.');
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click();
  expect(await stash()).toBe('0 used_up');
  await use('1');
  await expect.poll(stash).toBe('9 in_stash');

  await use('abc');
  await expect(page.getByText('Enter a number, like 2 or 2.5.')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).last().click();

  await page.getByRole('button', { name: /^Remove .* from project$/ }).click();
  await expect(page.getByRole('dialog').last()).toContainText('This project used 1 skein from your stash.');
  await page.getByRole('dialog').getByRole('button', { name: 'Remove and put it back' }).click();
  await expect.poll(stash).toBe('10 in_stash');
  expect(await sql(page, `select id from project_materials where material_id = '${m.id}'`)).toHaveLength(0);
});
