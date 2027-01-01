// Builds the test app for a virtual iPhone, wired to the local test backend only. Needs a Mac; GitHub's do it in .github/workflows/iphone.yml.
// The native part takes about 20 minutes and is kept. The JavaScript is always put in again.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const port = process.env.E2E_PORT ?? '4810';
const app = 'e2e/dist-ios/Craftfolio.app';
const env = {
  ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', NODE_ENV: 'production',
  EXPO_NO_DOTENV: '1', // never read .env: it holds the live project's address
  EXPO_PUBLIC_SUPABASE_URL: `http://localhost:${port}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
  EXPO_PUBLIC_REVENUECAT_API_KEY_IOS: 'fake', EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID: 'fake',
};
function run(command, cwd = '.') {
  console.log(`> ${command}`);
  const r = spawnSync(command, { stdio: 'inherit', shell: '/bin/bash', cwd, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Pass --clean after changing app.json or native packages.
if (process.argv.includes('--clean') || !existsSync(app)) {
  run('npx expo prebuild --platform ios --no-install --clean');
  // Its own name, so it can sit next to the App Store version.
  const project = `ios/${readdirSync('ios').find((f) => f.endsWith('.xcodeproj'))}/project.pbxproj`;
  const text = readFileSync(project, 'utf8');
  const renamed = text.replace(/PRODUCT_BUNDLE_IDENTIFIER = "?com\.getcraftfolio\.app"?;/g, 'PRODUCT_BUNDLE_IDENTIFIER = com.getcraftfolio.app.e2e;');
  if (renamed === text) throw new Error(`${project}: expected to find the app's identifier`);
  writeFileSync(project, renamed);
  run('pod install', 'ios');
  run('set -o pipefail; SKIP_BUNDLING=1 xcodebuild -workspace Craftfolio.xcworkspace -scheme Craftfolio -configuration Release -sdk iphonesimulator'
    + ' -destination "generic/platform=iOS Simulator" -derivedDataPath build ARCHS=arm64 COMPILER_INDEX_STORE_ENABLE=NO -quiet build 2>&1 | grep -vE "warning:|^\\s|note:"', 'ios');
  rmSync(app, { recursive: true, force: true });
  mkdirSync('e2e/dist-ios', { recursive: true });
  cpSync('ios/build/Build/Products/Release-iphonesimulator/Craftfolio.app', app, { recursive: true, verbatimSymlinks: true });
}

// The address is baked into the JavaScript, so always bundle it again.
rmSync(`${app}/assets`, { recursive: true, force: true });
run(`npx expo export:embed --platform ios --dev false --entry-file index.ts --bundle-output ${app}/main.jsbundle --assets-dest ${app} --reset-cache`);
run(`codesign --force --sign - --preserve-metadata=identifier,entitlements,flags ${app}`);
console.log(`Built ${app}`);
