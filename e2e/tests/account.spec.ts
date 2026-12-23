import type { Page } from '@playwright/test';
import { test, expect, start, signIn, sql, control } from '../fixtures';

const PASSWORD = 'test-password';
const uniq = () => `u${Math.random().toString(36).slice(2)}@example.test`;
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const dialog = (p: Page) => p.getByRole('dialog');
const profileTab = (p: Page) => p.getByRole('tab', { name: /profile/i }).click();
const signedOut = (p: Page) => expect(button(p, 'Sign in')).toBeVisible();
const setStore = (p: Page, s: object) => p.evaluate((x) => { (window as any).__store = x; }, s);
const user = async (p: Page, id: string) => (await sql(p, `select display_name, portfolio_slug, is_paid, onboarded_at from public.users where id = '${id}'`))[0];
const slow = (p: Page, url: string, ms: number) => p.route(url, async (r) => { await new Promise((f) => setTimeout(f, ms)); await r.continue().catch(() => {}); });
async function openUpgrade(p: Page) { await profileTab(p); await p.getByRole('button', { name: /Get Craftfolio Pro/ }).click(); await expect(button(p, 'Get Pro for $14.99')).toBeEnabled(); }
const buy = (p: Page) => button(p, 'Get Pro for $14.99').click();
async function fillSignIn(p: Page, a: { email: string; password: string }) {
  await p.getByPlaceholder('Your email address').fill(a.email);
  await p.getByPlaceholder('Your password').fill(a.password);
  await button(p, 'Sign in').click();
}
async function fillSignUp(p: Page, name: string, email: string) {
  await p.goto('/');
  await button(p, 'New here? Create an account').click();
  await p.getByPlaceholder('What people call you').fill(name);
  await p.getByPlaceholder('Your email address').last().fill(email);
  await p.getByPlaceholder('At least 8 characters').fill(PASSWORD);
  await button(p, 'Create account').click();
}
async function sessionTokens(p: Page, a: object) {
  return (await p.request.post('/auth/v1/token?grant_type=password', { data: a })).json();
}

test('sign-up to journal, however long confirming takes, and only once', async ({ page }) => {
  const email = uniq();
  await fillSignUp(page, '  Pat   Lee ', ` ${email} `);
  await expect(page.getByText(/confirmation link is on its way/)).toBeVisible();
  await expect(page.getByText(/If you already have an account, sign in or reset your password/)).toBeVisible();
  await button(page, 'Go to sign in').click();
  await expect(page.getByPlaceholder('Your email address')).toHaveValue(email);

  await fillSignIn(page, { email, password: PASSWORD });
  await expect(page.getByText(/isn’t confirmed yet/)).toBeVisible();
  const resend = page.waitForRequest(/\/auth\/v1\/resend/);
  await button(page, 'Send the email again').click();
  expect((await resend).postDataJSON()).toMatchObject({ type: 'signup', email });
  await expect(page.getByText(/^Sent\./)).toBeVisible();

  await control(page, 'confirm', { email });
  await sql(page, `update public.users set created_at = now() - interval '2 days' where email = '${email}'`);
  await button(page, 'Sign in').click();
  await expect(page.getByText('Welcome to Craftfolio')).toBeVisible();
  await page.reload(); // leaving halfway doesn't skip it
  await button(page, 'Get started').click();
  await expect(page.getByPlaceholder('Your name')).toHaveValue('Pat Lee');
  await button(page, 'Start my journal').click();
  await expect(page.getByText('What have you made?')).toBeVisible();
  await page.reload();
  await expect(page.getByText('What have you made?')).toBeVisible();

  // Another new account on the same phone is welcomed too.
  await profileTab(page);
  await button(page, 'Sign out').click();
  await signedOut(page);
  await start(page, { new: true });
  await expect(page.getByText('Welcome to Craftfolio')).toBeVisible();
});

test('someone who joined and made projects on v1.0.0 is not welcomed again', async ({ page }) => {
  const a = await control(page, 'user', { new: true, projects: 1 });
  await signIn(page, a);
  await expect(page.getByText('Granny square blanket')).toBeVisible();
  expect((await user(page, a.id)).onboarded_at).toBeTruthy();
});

test('sign-up: an existing address looks the same as a new one, and blank names are refused', async ({ page }) => {
  const a = await control(page, 'user', {});
  await fillSignUp(page, ' \u200B ', uniq());
  await expect(page.getByText('Please fill in all fields.')).toBeVisible();
  await fillSignUp(page, 'x'.repeat(60), a.email);
  await expect(page.getByText(/confirmation link is on its way/)).toBeVisible();
  await button(page, 'Reset my password').click();
  await expect(page.getByPlaceholder('Your email address').last()).toHaveValue(a.email);
});

test('a new account never sees the journal before the welcome', async ({ page }) => {
  await slow(page, '**/rest/v1/users*', 1200);
  let flashed = false;
  await start(page, { new: true });
  const until = page.getByText('Welcome to Craftfolio');
  while (!(await until.isVisible())) { flashed ||= await page.getByRole('tab', { name: /journal/i }).isVisible(); await page.waitForTimeout(50); }
  expect(flashed).toBe(false);
});

test('the onboarding name survives a slow load and a failed save', async ({ page }) => {
  const a = await start(page, { new: true, name: 'Old Name' });
  await slow(page, '**/rest/v1/users*display_name*', 1000);
  await button(page, 'Get started').click();
  const field = page.getByPlaceholder('Your name');
  await field.fill('안나');
  await page.waitForTimeout(1500);
  await expect(field).toHaveValue('안나');

  await page.route('**/rest/v1/users*', (r) => r.request().method() === 'PATCH' ? r.abort() : r.continue());
  await button(page, 'Start my journal').click();
  await expect(page.getByText(/Couldn’t save your name/)).toBeVisible();
  await expect(field).toHaveValue('안나');
  await page.unroute('**/rest/v1/users*');
  await button(page, 'Start my journal').click();
  await expect(page.getByText('What have you made?')).toBeVisible();
  const row = await user(page, a.id);
  expect(row.display_name).toBe('안나');
  expect(row.portfolio_slug).toMatch(/^crafter-[a-z0-9]{8}$/);
});

test('password reset with an emailed code', async ({ page }) => {
  const a = await control(page, 'user', { projects: 1 });
  await page.goto('/');
  await page.getByPlaceholder('Your email address').fill(` ${a.email} `);
  await button(page, 'Forgot password?').click();
  await button(page, 'Email me a code').click();
  const code = page.getByPlaceholder('6-digit code'), next = page.getByPlaceholder('At least 8 characters');
  await code.fill('000000');
  await next.fill('brand-new-pass');
  await button(page, 'Save new password').click();
  await expect(page.getByText(/wrong or has expired/)).toBeVisible();

  // The code is accepted but the password isn't: stay here, and don't ask for the used code again.
  await code.fill((await control(page, 'recovery-code', { email: a.email })).code);
  await next.fill(a.password);
  await button(page, 'Save new password').click();
  await expect(page.getByText(/already your password/)).toBeVisible();
  await expect(code).toHaveCount(0);
  await next.fill('brand-new-pass');
  await button(page, 'Save new password').click();
  await expect(dialog(page)).toContainText('Password changed');
  await button(page, 'OK').click();
  await expect(page.getByText('Granny square blanket')).toBeVisible();
  expect((await sessionTokens(page, { ...a, password: 'brand-new-pass' })).access_token).toBeTruthy();
});

test('leaving a reset after the code was accepted signs out again', async ({ page }) => {
  const a = await control(page, 'user', {});
  await page.goto('/');
  await button(page, 'Forgot password?').click();
  await page.getByPlaceholder('Your email address').last().fill(a.email);
  await button(page, 'Email me a code').click();
  await page.getByPlaceholder('6-digit code').fill((await control(page, 'recovery-code', { email: a.email })).code);
  await page.getByPlaceholder('At least 8 characters').fill(a.password);
  await button(page, 'Save new password').click();
  await expect(page.getByText('Choose a new password')).toBeVisible();
  await button(page, 'Back').last().click();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')).length)).toBe(0);
  await page.reload();
  await signedOut(page);
});

test('closing the app in the middle of a reset does not leave it signed in', async ({ page }) => {
  const a = await control(page, 'user', { projects: 1 });
  await page.goto('/');
  await button(page, 'Forgot password?').click();
  await page.getByPlaceholder('Your email address').last().fill(a.email);
  await button(page, 'Email me a code').click();
  await page.getByPlaceholder('6-digit code').fill((await control(page, 'recovery-code', { email: a.email })).code);
  await page.getByPlaceholder('At least 8 characters').fill(a.password);
  await button(page, 'Save new password').click();
  await expect(page.getByText('Choose a new password')).toBeVisible();
  // Not even when it starts again without a connection.
  await page.route('**/auth/v1/**', (r) => r.abort());
  await page.reload();
  await signedOut(page);
  await page.unroute('**/auth/v1/**');
  await page.reload();
  await signedOut(page);
  // A normal sign-in afterwards sticks.
  await fillSignIn(page, a);
  await expect(page.getByText('Granny square blanket')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Granny square blanket')).toBeVisible();
});

test('a new password whose reply was lost can be saved again', async ({ page }) => {
  const a = await control(page, 'user', { projects: 1 });
  await page.goto('/');
  await button(page, 'Forgot password?').click();
  await page.getByPlaceholder('Your email address').last().fill(a.email);
  await button(page, 'Email me a code').click();
  await page.getByPlaceholder('6-digit code').fill((await control(page, 'recovery-code', { email: a.email })).code);
  await page.getByPlaceholder('At least 8 characters').fill('brand-new-pass');
  let lost = false;
  await page.route('**/auth/v1/user*', async (route) => {
    if (route.request().method() !== 'PUT' || lost) return route.fallback();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await button(page, 'Save new password').click();
  await expect(page.getByText(/Couldn’t connect/)).toBeVisible();
  await button(page, 'Save new password').click();
  await expect(dialog(page)).toContainText('Password changed');
});

test('a link carrying someone else’s session is ignored', async ({ page }) => {
  const s = await sessionTokens(page, await control(page, 'user', { projects: 1 }));
  await page.goto(`/auth/callback#access_token=${s.access_token}&refresh_token=${s.refresh_token}&type=recovery`);
  await signedOut(page);
});

test('spaces around the email don’t stop a sign-in, and a wrong password says what to do', async ({ page }) => {
  const a = await control(page, 'user', {});
  await page.goto('/');
  await page.getByPlaceholder('Your email address').evaluate((i: HTMLInputElement) => { i.type = 'text'; }); // browsers trim email inputs; phones don't
  await fillSignIn(page, { email: ` ${a.email} `, password: 'wrong-password' });
  await expect(page.getByText(/don’t match/)).toBeVisible();
  await fillSignIn(page, { email: ` ${a.email} `, password: a.password });
  await expect(page.getByRole('tab', { name: /journal/i })).toBeVisible();
});

test('offline with an expired session: says so, keeps the session, and recovers', async ({ page }) => {
  await start(page, { projects: 1 });
  await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.includes('auth-token'))!; const s = JSON.parse(localStorage[k]); s.expires_at = 1000; localStorage[k] = JSON.stringify(s); });
  let off = true;
  await page.route(/\/(auth|rest)\/v1\//, (r) => off ? r.abort() : r.continue());
  await page.reload();
  await expect(page.getByText('You’re offline')).toBeVisible({ timeout: 10_000 });
  await button(page, 'Try again').click();
  await expect(button(page, 'Trying…')).toBeVisible();
  off = false;
  await expect(page.getByText('Granny square blanket')).toBeVisible({ timeout: 20_000 });
});

test('signing out works when the server can’t be told, and the next buyer gets their own purchase', async ({ page }) => {
  await start(page);
  await profileTab(page);
  await page.route('**/auth/v1/logout*', (r) => r.abort());
  await button(page, 'Sign out').click();
  await signedOut(page);
  await expect.poll(() => page.evaluate(() => (window as any).__storeUser())).toBe('anonymous');
  await page.reload();
  await signedOut(page);
  const b = await control(page, 'user', {});
  await fillSignIn(page, b);
  await openUpgrade(page);
  await buy(page);
  await expect(page.getByText('You have Craftfolio Pro')).toBeVisible();
  await expect.poll(async () => (await user(page, b.id)).is_paid).toBe(true);
});

test('no purchase or restore while the store can’t sign in as this person', async ({ page }) => {
  await start(page);
  await openUpgrade(page);
  await setStore(page, { loginFails: true });
  let bought = false;
  page.on('request', (r) => { bought ||= r.url().includes('/test/purchase'); });
  for (const name of ['Get Pro for $14.99', 'Restore purchase']) {
    await button(page, name).click();
    await expect(dialog(page)).toContainText('Couldn’t connect to the store');
    await button(page, 'OK').click();
  }
  expect(bought).toBe(false);
});

for (const [name, store, message] of [
  ['cancelled', { outcome: 'cancel' }, null],
  ['no offering', { noOffering: true }, 'Pro isn’t available right now'],
  ['pending', { outcome: 'pending' }, 'Payment pending'],
  ['paid but still unlocking', { outcome: 'unentitled' }, 'Payment received'],
  ['error', { outcome: 'error' }, 'The purchase didn’t go through'],
] as const) test(`buying: ${name}`, async ({ page }) => {
  await start(page);
  await openUpgrade(page);
  await setStore(page, store);
  await buy(page);
  if (message) {
    await expect(dialog(page)).toContainText(message);
    await button(page, 'OK').click();
  } else await page.waitForTimeout(800);
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, 'Get Pro for $14.99')).toBeEnabled();
});

for (const how of ['the store says so', 'the app comes back']) test(`a pending payment unlocks when ${how}`, async ({ page }) => {
  const a = await start(page);
  await openUpgrade(page);
  await setStore(page, { outcome: 'pending' });
  await buy(page);
  await button(page, 'OK').click();
  await control(page, 'purchase', { userId: a.id });
  if (how === 'the store says so') await page.evaluate(() => (window as any).__storeUpdate());
  else for (const state of ['hidden', 'visible']) await page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await expect(page.getByText('You have Craftfolio Pro')).toBeVisible();
  await expect.poll(async () => (await user(page, a.id)).is_paid).toBe(true);
});

test('a slow restore never reaches the next account', async ({ page }) => {
  const a = await start(page);
  await openUpgrade(page);
  await control(page, 'purchase', { userId: a.id });
  await setStore(page, { restoreDelay: 4000 });
  await button(page, 'Restore purchase').click();
  await page.waitForTimeout(300);
  await button(page, 'Close').click();
  await button(page, 'Sign out').click();
  await signedOut(page);
  const b = await control(page, 'user', { name: 'Free Fred' });
  await fillSignIn(page, b);
  await profileTab(page);
  await page.waitForTimeout(4500);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Get Craftfolio Pro/ })).toBeVisible();
  expect((await user(page, b.id)).is_paid).toBe(false);
});

test('adding a project waits for the Pro check, and still stops free accounts at the limit', async ({ page }) => {
  const paid = await control(page, 'user', { projects: 4, paid: true });
  await slow(page, '**/rest/v1/users*is_paid*', 2000);
  await slow(page, '**/test/entitled*', 2000);
  await signIn(page, paid);
  await button(page, 'Add project').click();
  await page.waitForTimeout(500);
  await expect(page.getByText('You’ve filled your 3 free projects')).toHaveCount(0);
  await expect(page.getByText('You’ve filled your 3 free projects').or(button(page, 'Add project'))).toHaveCount(0, { timeout: 8000 });
  await page.unrouteAll();
  await page.goto('/');
  await profileTab(page);
  await button(page, 'Sign out').click();
  await signedOut(page);
  await start(page, { projects: 3 });
  await button(page, 'Add project').click();
  await expect(page.getByText('You’ve filled your 3 free projects')).toBeVisible();
});

test('deleting an account when the reply is lost, and when it really failed', async ({ page }) => {
  const a = await start(page, { projects: 1 });
  await profileTab(page);
  const del = async () => { await button(page, 'Delete account').click(); await button(page, 'Delete my account').click(); };
  await page.route('**/functions/v1/delete-account', (r) => r.abort());
  await del();
  await expect(dialog(page)).toContainText('Your account wasn’t deleted');
  await button(page, 'OK').click();
  await page.unroute('**/functions/v1/delete-account');
  await page.route('**/functions/v1/delete-account', async (r) => { await r.fetch(); await r.abort(); });
  await del();
  await expect(dialog(page)).toContainText('Account deleted');
  await button(page, 'OK').click();
  await signedOut(page);
  expect((await sql(page, `select count(*)::int as n from auth.users where id = '${a.id}'`))[0].n).toBe(0);
});

test('profile: names are cleaned, limited and refused when blank', async ({ page }) => {
  const a = await start(page);
  await profileTab(page);
  await page.getByText('Robin Tester').click();
  const input = page.getByPlaceholder('Display name');
  await input.fill('   ');
  await button(page, 'Save name').click();
  await expect(page.getByText(/Type a name first/)).toBeVisible();
  await input.fill('W'.repeat(80));
  await button(page, 'Save name').click();
  await expect(page.getByText('W'.repeat(40), { exact: true })).toBeVisible();
  expect((await user(page, a.id)).display_name).toBe('W'.repeat(40));
});

for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) test(`account pictures ${w}`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  const shot = async (n: string) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `e2e/shots/account-${n}-${w}.png` });
    // Nothing may be wider than the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth), n).toBeLessThanOrEqual(w);
  };
  const a = await control(page, 'user', { new: true });
  await page.goto('/');
  await signedOut(page);
  await shot('signin');
  await fillSignIn(page, { ...a, password: 'wrong-one' });
  await expect(page.getByText(/don’t match/)).toBeVisible();
  await shot('signin-error');
  await fillSignUp(page, 'Pat', a.email);
  await shot('signup-sent');
  await button(page, 'Back').last().click();
  await shot('signup');
  await page.goto('/');
  await button(page, 'Forgot password?').click();
  await page.getByPlaceholder('Your email address').last().fill(a.email);
  await shot('forgot');
  await button(page, 'Email me a code').click();
  await expect(page.getByPlaceholder('6-digit code')).toBeVisible();
  await shot('reset');
  await signIn(page, a);
  await expect(page.getByText('Welcome to Craftfolio')).toBeVisible();
  await shot('welcome');
  await button(page, 'Get started').click();
  await shot('name');
  await button(page, 'Start my journal').click();
  await profileTab(page);
  await expect(page.getByRole('button', { name: /Get Craftfolio Pro/ })).toBeVisible();
  await shot('profile');
  await page.getByText('Robin Tester').click();
  await shot('profile-edit');
  await button(page, 'Cancel').click();
  await page.getByText('Delete account').scrollIntoViewIfNeeded();
  await shot('profile-end');
  await openUpgrade(page);
  await shot('upgrade');
  await buy(page);
  await expect(page.getByText('You have Craftfolio Pro')).toBeVisible();
  await button(page, 'Done').click();
  await shot('profile-pro');
});
