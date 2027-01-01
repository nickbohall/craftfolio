// Runs the phone tests: starts the virtual phone and the local backend if needed, installs the test app, plays the flows.
//   npm run phone                  every flow
//   npm run phone -- project stash only these flows
//   npm run phone -- --show        open the phone in a window (it must not be running already)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { androidEnv } from './android-env.mjs';

const args = process.argv.slice(2);
const names = args.filter((a) => !a.startsWith('--'));
const port = process.env.E2E_PORT ?? '4810';
const apk = 'e2e/dist-android/craftfolio-e2e.apk';
const shots = resolve('e2e/shots/android');
const photos = resolve('e2e/.tmp/photos');
const env = { ...androidEnv, E2E_PORT: port, E2E_PHOTOS: photos, MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => spawnSync('adb', ['-e', ...a], { env, encoding: 'utf8' });
const must = (r, what) => { if (r.status !== 0) { console.error(`${what} failed:\n${r.stdout}${r.stderr}`); process.exit(1); } };
async function until(what, seconds, ready) {
  for (let i = 0; i < seconds; i++) { if (await ready()) return; await sleep(1000); }
  console.error(`${what} did not start in ${seconds} seconds.`); process.exit(1);
}

if (!existsSync(apk)) { console.error('No test app yet. Run: npm run phone:build'); process.exit(1); }
if (!existsSync(join(photos, '0.jpg'))) must(spawnSync('npx tsx e2e/phone/photos.mts', { shell: true, env, encoding: 'utf8' }), 'Making sample photos');

const booted = () => adb('shell', 'getprop', 'sys.boot_completed').stdout?.trim() === '1';
if (!booted()) {
  console.log('Starting the virtual phone…');
  const view = args.includes('--show') ? [] : ['-no-window'];
  spawn('emulator', ['-avd', 'craftfolio', '-no-audio', '-no-boot-anim', ...view], { env, detached: true, stdio: 'ignore' }).unref();
  await until('The virtual phone', 240, booted);
}
// Steady screens, and the on-screen keyboard always shown, as on a real phone.
for (const s of ['global window_animation_scale 0', 'global transition_animation_scale 0', 'global animator_duration_scale 0', 'secure show_ime_with_hard_keyboard 1'])
  adb('shell', `settings put ${s}`);
adb('shell', 'mkdir -p /sdcard/Pictures/Craft');
for (const f of readdirSync(photos)) {
  adb('push', join(photos, f), `/sdcard/Pictures/Craft/${f}`);
  adb('shell', `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/Craft/${f}`);
}

const healthy = () => fetch(`http://localhost:${port}/test/health`).then((r) => r.ok, () => false);
if (await healthy()) { console.error(`Something is already using port ${port}. Stop it first, so the tests use a fresh backend.`); process.exit(1); }
const backend = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'e2e/server.ts'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => backend.kill());
await until('The local backend', 40, healthy);

must(adb('reverse', `tcp:${port}`, `tcp:${port}`), 'Connecting the phone to the backend');
must(adb('install', '-r', apk), 'Installing the test app');
adb('logcat', '-c');

rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const flows = readdirSync('e2e/phone/flows').filter((f) => f.endsWith('.yaml') && (!names.length || names.some((n) => f.includes(n))));
const emulator = adb('get-serialno').stdout.trim(); // a real phone may be plugged in too
const run = spawnSync(`maestro.bat --device ${emulator} test --test-output-dir "${shots}" -e PORT=${port} ${flows.map((f) => `"e2e/phone/flows/${f}"`).join(' ')}`, { shell: true, env, stdio: 'inherit' });

const crashes = adb('logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E').stdout.split('\n').filter((l) => /FATAL|ReactNativeJS/.test(l) && !l.includes('[RevenueCat]')); // the test store key is fake
if (crashes.length) console.log(`\nThe app logged errors:\n${[...new Set(crashes)].slice(0, 20).join('\n')}`);
console.log(`Screenshots: ${shots}`);
process.exit(run.status || (crashes.some((l) => l.includes('FATAL')) ? 1 : 0));
