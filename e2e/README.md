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

## On a virtual Android phone

The same app and local backend, but the real Android build, keyboard, photo picker and layout.

    npm run phone:build              # build the test app on this PC (add -- --clean after changing app.json or native packages)
    npm run phone                    # start the phone, install, play every flow in e2e/phone/flows
    npm run phone -- project         # only flows with "project" in the name
    npm run phone -- --show          # open the phone in a window, if it isn't running yet

- `steps/signal.js` sets the signal: `off`, `lost` (saved, but the reply never arrives), `slow` or `on`.
- Screenshots go to `e2e/shots/android`. The run also fails if the app crashed.
- The test app is `com.getcraftfolio.app.e2e`, so it never replaces the Google Play version.
- Tools live in `G:\programming\tools` (`android-sdk`, `jdk17`, `maestro`); `android-env.mjs` points at them.
  For hand-typed commands, run `. /g/programming/tools/android-env.sh` first.
- Setting up again: install the SDK packages, then create a `pixel_8` virtual phone named `craftfolio`
  from `system-images;android-36;google_apis_playstore;x86_64`.

## On a virtual iPhone

The same flows on a Mac that GitHub lends us, because this PC can't run iPhones. Free while the repo is public.

    gh workflow run iphone.yml                       # every flow, on main (add --ref <branch> for another)
    gh workflow run iphone.yml -f flows="stash scan" # only some
    gh run watch                                     # about 30 minutes, 12 more when native packages changed
    gh run download -n iphone-shots -D e2e/shots/iphone

- "Not acquired by Runner" means GitHub had no free Mac. Nothing ran; use `gh run rerun <id>`.
- `backend.log`, next to the screenshots, lists every request with its time.
- Where the two phones differ (going back, closing the keyboard, share sheet), the difference lives in `e2e/phone/steps`.
- `patches/` raises the priority of photo resizing on iPhone. Check it's still needed when updating Expo.

Still needs a real phone or store account: the real camera, purchases, Apple and Google sign-in, haptics,
and swiping back from the left edge on an iPhone (the tests tap Back or Cancel there).
