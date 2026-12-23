import { test as base, expect, type Page } from '@playwright/test';

type Account = { id: string; email: string; password: string };
type AccountOptions = { email?: string; password?: string; name?: string; paid?: boolean; projects?: number; new?: boolean };

/** Calls a test control on the local backend (see handleTest in server.ts). */
export async function control<T = any>(page: Page, path: string, body: object = {}): Promise<T> {
  const r = await page.request.post(`/test/${path}`, { data: body });
  expect(r.ok(), `test control ${path}: ${await r.text()}`).toBeTruthy();
  return r.json();
}
export const sql = <T = any>(page: Page, query: string) => control<T[]>(page, 'sql', { sql: query });

export async function signIn(page: Page, a: Account) {
  await page.goto('/');
  await page.getByPlaceholder(/email/i).fill(a.email);
  await page.getByPlaceholder(/password/i).first().fill(a.password);
  await page.getByText(/^(sign in|log in)$/i).last().click();
}

/** Creates an account with the given state and signs in to the journal. */
export async function start(page: Page, options: AccountOptions = {}): Promise<Account> {
  const account = await control<Account>(page, 'user', options);
  await signIn(page, account);
  if (!options.new) await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
  return account;
}

// Every test fails if the app throws, or tries to reach anything but the local backend.
export const test = base.extend<{ guard: void }>({
  guard: [async ({ page }, use) => {
    const problems: string[] = [];
    await page.context().route((url) => !['localhost', '127.0.0.1'].includes(url.hostname) && /^https?:$/.test(url.protocol), (route) => {
      problems.push(`blocked request to ${route.request().url()}`);
      return route.abort();
    });
    page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`));
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});
export { expect };
