# Craftfolio

A photo-first journal for people who make things by hand: what you made, who it was for, and what
you used. Works for any craft, not just knitting. "Your handmade portfolio."

- App: this repo (Expo 54, React Native, TypeScript, npm). Live on the App Store as v1.0.0.
- Website and shared pages: `../craftfolio-web` (Next.js on Vercel, project `craftfolio-web-ffj4`, getcraftfolio.com).
- Backend: Supabase `tqdlsiwbrjrveuudxydy`. Purchases: RevenueCat, entitlement `premium`.
- First user: Angela, who does 7+ crafts. The original spec is in `docs/spec-v1.md`; this file wins where they differ.

## Free and Pro (agreed Dec 2026)

- **Free:** 3 projects, sharing, materials and stash. People already over the limit keep everything.
- **Pro, $14.99 once:** unlimited projects and label scanning. No subscription, ever.
- The limit and fallback price live in `src/lib/plan.ts`; the app shows the store's real price.
- 90-day test: 200 active users and 8 sales. Learning matters more than revenue; it should cover its costs.
- `users.is_paid` is set only by the `sync-premium` edge function. Clients cannot write it.

## Checks

    npm run check       # types and unit tests
    npm run e2e:build   # rebuild the browser test version (about 20 s)
    npm run e2e         # real screens against a local copy of the backend; see e2e/README.md
    npm run phone:build # rebuild the Android test app on this PC (about 1 min)
    npm run phone       # the same backend on a virtual Android phone (about 7 min; add a word to run some flows)
    gh workflow run iphone.yml --ref <branch>   # the same flows on a virtual iPhone at GitHub (about 30 min)

Look at `e2e/shots/` after any visual change. Before sending Nick a build, run that phone's flows too.
A real phone or store account is still needed for the real camera, purchases, and Apple/Google sign-in.

## Rules

- Database changes are migrations in `supabase/migrations`, tested by the e2e suite. They reach people on
  v1.0.0 at once, so they must stay compatible with it. App changes reach people only through an App Store release.
- Ask Nick before: App Store submissions, price changes, deleting user data.
- API keys live only in edge function secrets. Never in the app.
- Stash counts change only through the database functions in `src/lib/stash.ts`. Never do that arithmetic on the phone.
- Check `error` on every write before showing it as done.
- Dates: `src/lib/forms.ts` helpers, never `toISOString()`. Typed numbers: `parseAmount`.
- A failed label scan falls back to typing it in, without an error.
- Material fields follow the material's type, never the project's craft.

## Design

Warm, soft, handmade. Red panda mascot (Kakao Friends flat style), lavender `#C3B1E1`, cream `#FAF8F5`, no sharp edges.

- Build screens from `src/components/ui.tsx`, `src/constants/colors.ts` and `src/constants/typography.ts`.
- The two signatures are the crocheted scallop edge under lavender headers and the "Made for" gift tag. Keep the rest quiet.
- Photos lead. Sentence case. No all-caps labels, no stacks of identical boxed cards.
- Fredoka for names and buttons, Figtree for reading. Set `fontFamily`, never `fontWeight`.
