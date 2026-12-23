// Builds the browser test version of the app, wired to the local test backend only.
import { spawnSync } from 'node:child_process';
const port = process.env.E2E_PORT ?? '4810';
const out = process.env.E2E_DIST ?? 'e2e/dist';
const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--no-minify'], {
  stdio: 'inherit', shell: true,
  env: {
    ...process.env, CRAFTFOLIO_E2E: '1', CI: '1', EXPO_NO_TELEMETRY: '1',
    EXPO_NO_DOTENV: '1', // never read .env: it holds the live project's address
    EXPO_PUBLIC_SUPABASE_URL: `http://localhost:${port}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
    EXPO_PUBLIC_REVENUECAT_API_KEY_IOS: 'fake', EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID: 'fake',
  },
});
process.exit(r.status ?? 1);
