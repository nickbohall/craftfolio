// Runs the phone tests on a virtual iPhone. Needs a Mac; GitHub's do it in .github/workflows/iphone.yml.
//   node e2e/phone/ios-run.mjs                  every flow
//   node e2e/phone/ios-run.mjs project stash    only these flows
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, loadavg } from 'node:os';
import { join, resolve } from 'node:path';

const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const port = process.env.E2E_PORT ?? '4810';
const app = 'e2e/dist-ios/Craftfolio.app';
const shots = resolve('e2e/shots/iphone');
const photos = resolve('e2e/.tmp/photos');
const env = {
  ...process.env, E2E_PORT: port, E2E_PHOTOS: photos, E2E_LOG: join(shots, 'backend.log'),
  MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true', MAESTRO_DRIVER_STARTUP_TIMEOUT: '900000',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const simctl = (...a) => spawnSync('xcrun', ['simctl', ...a], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const must = (r, what) => { if (r.status !== 0) { console.error(`${what} failed:\n${r.stdout}${r.stderr}`); process.exit(1); } return r.stdout; };
async function until(what, seconds, ready) {
  for (let i = 0; i < seconds; i++) { if (await ready()) return; await sleep(1000); }
  console.error(`${what} did not start in ${seconds} seconds.`); process.exit(1);
}

if (!existsSync(app)) { console.error('No test app yet. Run: node e2e/phone/ios-build.mjs'); process.exit(1); }
if (!existsSync(join(photos, '0.jpg'))) must(spawnSync('npx tsx e2e/phone/photos.mts', { shell: true, env, encoding: 'utf8' }), 'Making sample photos');

// The newest plain iPhone this Mac has.
const list = Object.entries(JSON.parse(must(simctl('list', 'devices', 'available', '-j'), 'Listing phones')).devices)
  .filter(([system]) => system.includes('iOS')).sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true })).flatMap(([system, d]) => d.map((x) => ({ ...x, system })));
const phone = process.env.E2E_IPHONE ? list.find((d) => d.name === process.env.E2E_IPHONE) : list.find((d) => /^iPhone \d+$/.test(d.name));
if (!phone) { console.error(`No such phone. This Mac has: ${[...new Set(list.map((d) => d.name))].join(', ')}`); process.exit(1); }
console.log(`Starting ${phone.name}, ${phone.system.split('.').pop()}…`);
// The on-screen keyboard always shown, as on a real phone.
spawnSync('defaults', ['write', 'com.apple.iphonesimulator', 'ConnectHardwareKeyboard', '-bool', 'false']);
must(simctl('bootstatus', phone.udid, '-b'), 'Starting the virtual iPhone');
simctl('spawn', phone.udid, 'defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', 'true'); // steady screens
must(simctl('addmedia', phone.udid, ...readdirSync(photos).map((f) => join(photos, f))), 'Adding photos');

rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const healthy = () => fetch(`http://localhost:${port}/test/health`).then((r) => r.ok, () => false);
if (await healthy()) { console.error(`Something is already using port ${port}. Stop it first, so the tests use a fresh backend.`); process.exit(1); }
const backend = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'e2e/server.ts'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => backend.kill());
await until('The local backend', 60, healthy);

must(simctl('install', phone.udid, app), 'Installing the test app');
const began = Date.now();
console.log(`${new Date().toISOString()} starting the flows; load ${loadavg()[0].toFixed(1)}`);
const flows = readdirSync('e2e/phone/flows').filter((f) => f.endsWith('.yaml') && (!names.length || names.some((n) => f.includes(n))));
const play = () => spawnSync('maestro', ['--device', phone.udid, 'test', '--test-output-dir', shots, '-e', `PORT=${port}`, '-e', `IPAD=${phone.name.startsWith('iPad')}`, ...flows.map((f) => `e2e/phone/flows/${f}`)], { env, stdio: 'inherit' });
// Maestro's own driver sometimes dies on a busy Mac, and every flow after it fails. That says nothing about the app, so start over, once.
const driverDied = () => readdirSync(shots, { recursive: true }).some((f) => /xctest_runner.*\.log$/.test(f) && readFileSync(join(shots, f), 'utf8').includes('Restarting after unexpected exit'));
let run = play();
if (run.status !== 0 && driverDied()) {
  console.log('Maestro lost its connection to the phone. Playing the flows again.');
  for (const f of readdirSync(shots)) if (f !== 'backend.log') rmSync(join(shots, f), { recursive: true, force: true });
  run = play();
}

const reports = join(homedir(), 'Library', 'Logs', 'DiagnosticReports');
const crashes = existsSync(reports) ? readdirSync(reports).filter((f) => f.startsWith('Craftfolio') && statSync(join(reports, f)).mtimeMs > began) : [];
for (const f of crashes) console.log(`\nThe app crashed: ${f}\n${readFileSync(join(reports, f), 'utf8').slice(0, 3000)}`);
console.log(`Screenshots: ${shots}`);
process.exit(run.status || (crashes.length ? 1 : 0));
