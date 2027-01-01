// Builds an installable Android test app on this PC, wired to the local test backend only.
// It has its own package name, so it can sit next to the Google Play version on the same phone.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { androidEnv } from './android-env.mjs';

const port = process.env.E2E_PORT ?? '4810';
const env = {
  ...androidEnv, CI: '1', EXPO_NO_TELEMETRY: '1', NODE_ENV: 'production',
  EXPO_NO_DOTENV: '1', // never read .env: it holds the live project's address
  EXPO_PUBLIC_SUPABASE_URL: `http://localhost:${port}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
  EXPO_PUBLIC_REVENUECAT_API_KEY_IOS: 'fake', EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID: 'fake',
};
function run(command, cwd = '.') {
  const r = spawnSync(command, { stdio: 'inherit', shell: true, cwd, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
/** Replaces text that must be there, so a template change fails loudly instead of quietly. */
function patch(file, from, to) {
  const text = readFileSync(file, 'utf8');
  if (text.includes(to)) return;
  if (!text.includes(from)) throw new Error(`${file}: expected to find ${from}`);
  writeFileSync(file, text.replace(from, to));
}

// android/ is generated. Pass --clean after changing app.json or native packages.
if (process.argv.includes('--clean') || !existsSync('android')) run('npx expo prebuild --platform android --no-install --clean');
patch('android/app/build.gradle', "applicationId 'com.getcraftfolio.app'", "applicationId 'com.getcraftfolio.app.e2e'");
patch('android/app/src/main/AndroidManifest.xml', '<application ', '<application android:usesCleartextTraffic="true" ');

// The address is baked into the JavaScript, so always bundle it again.
run('.\\gradlew.bat app:createBundleReleaseJsAndAssets --rerun app:assembleRelease -PreactNativeArchitectures=x86_64 --console=plain', 'android');
mkdirSync('e2e/dist-android', { recursive: true });
copyFileSync('android/app/build/outputs/apk/release/app-release.apk', 'e2e/dist-android/craftfolio-e2e.apk');
console.log('Built e2e/dist-android/craftfolio-e2e.apk');
