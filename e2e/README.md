# Testing Craftfolio on this PC

The real app screens run in a phone-sized browser against a local copy of the backend.
Nothing here can reach the live project: `.env` is ignored and non-local requests are blocked.

    npm run e2e:build     # rebuild after changing app code (about 20 s)
    npm run e2e           # run the browser tests (starts the backend itself)
    npm run e2e:serve     # or open http://localhost:4810 and click around

- `server.ts`: real Postgres (PGlite) with the real migrations and access rules, plus the real
  edge functions. Only the AI and RevenueCat replies are faked.
- `shims/`: stand-ins for phone-only modules (camera, store, secure storage, alerts, date picker).
- `fixtures.ts`: `start(page, { projects, paid, new })` makes an account and signs in;
  `sql(page, '...')` reads the database; `control(page, ...)` steers the backend.
- In the page: `window.__picker = { cancel, denyCamera, count }`,
  `window.__store = { outcome: 'success'|'cancel'|'error'|'pending', offline, noOffering }`,
  and `window.__shares` lists what was shared. `__store` also takes `unentitled`, `loginFails` and `restoreDelay`;
  `window.__storeUpdate()` sends the store's "purchase changed" event.
- Run two copies side by side with `E2E_PORT` and `E2E_DIST`.

Not covered: real camera, real App Store purchases, Apple and Google sign-in, keyboards, haptics,
and native layout differences. Those need a phone.
