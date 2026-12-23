import { test, start, expect } from '../fixtures';

// Saves a picture of the main screens to e2e/shots, for eyeballing a design change.
const sizes = { phone: { width: 390, height: 844 }, small: { width: 320, height: 568 } };
for (const [name, viewport] of Object.entries(sizes)) {
  test(`pictures: ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const shot = async (n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `e2e/shots/${name}-${n}.png` }); };
    await page.goto('/');
    await expect(page.getByPlaceholder(/email/i)).toBeVisible();
    await shot('signin');
    await start(page, { projects: 7 });
    await expect(page.getByText('Granny square blanket')).toBeVisible();
    await shot('journal');
    await page.getByRole('tab', { name: /stash/i }).click();
    await shot('stash');
    await page.getByRole('tab', { name: /profile/i }).click();
    await shot('profile');
    await page.getByRole('tab', { name: /journal/i }).click();
    await page.getByText('Granny square blanket').click();
    await shot('project');
  });
}
