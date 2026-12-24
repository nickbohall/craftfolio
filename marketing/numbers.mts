// The weekly scoreboard. Prints it and adds a line to marketing/numbers.csv.
//   npx tsx --env-file-if-exists=marketing/.env marketing/numbers.mts
// Store search places need no key. The rest needs SUPABASE_SECRET_KEY in marketing/.env; it only counts.
import { appendFileSync, existsSync } from 'node:fs';

const APP_ID = 6761485499;
const SEARCHES = ['craftfolio', 'craft journal', 'craft tracker', 'craft project tracker', 'knitting journal', 'yarn stash tracker'];
const GOAL = { active: 200, sales: 8 };
const DB = process.env.SUPABASE_URL ?? 'https://tqdlsiwbrjrveuudxydy.supabase.co';
const key = process.env.SUPABASE_SECRET_KEY;
const FILE = process.env.NUMBERS_FILE ?? 'marketing/numbers.csv';

const day = 86_400_000;
const since = (days: number) => new Date(Date.now() - days * day).toISOString();

async function rows<T>(path: string): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${DB}/rest/v1/${path}`, {
      headers: { apikey: key!, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` },
    });
    if (!res.ok) throw new Error(`The database said ${res.status} for ${path.split('?')[0]}`);
    const page = (await res.json()) as T[];
    all.push(...page);
    if (page.length < 1000) return all;
  }
}
const people = (r: { user_id: string }[]) => new Set(r.map((x) => x.user_id)).size;

const numbers: Record<string, string | number> = { date: new Date().toLocaleDateString('en-CA') };
for (const term of SEARCHES) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'software', country: 'us', limit: '200' })}`;
  const res = await fetch(url);
  if (!res.ok) {
    numbers[`search: ${term}`] = 'unknown';
    continue;
  }
  const { results } = (await res.json()) as { results: { trackId: number }[] };
  const at = results.findIndex((a) => a.trackId === APP_ID);
  numbers[`search: ${term}`] = at < 0 ? 'not in 200' : at + 1;
}
const store = await fetch(`https://itunes.apple.com/lookup?id=${APP_ID}&country=us`);
numbers['App Store ratings'] = store.ok ? ((await store.json()).results[0]?.userRatingCount ?? 0) : 'unknown';

const fromDb = ['new people, 7 days', 'active, 30 days', 'new projects, 7 days', 'people sharing, 30 days', 'saw the upgrade page, 30 days', 'sales, all time'];
if (key) {
  // "Active" is opening the app or adding a project. Version 1.0.0 doesn't report opens.
  const [joined, events, projects, sales] = await Promise.all([
    rows<{ id: string }>(`users?select=id&order=id&created_at=gte.${since(7)}`),
    rows<{ user_id: string; name: string }>(`app_events?select=user_id,name&order=id&created_at=gte.${since(30)}`),
    rows<{ user_id: string; created_at: string }>(`projects?select=user_id,created_at&order=id&created_at=gte.${since(30)}`),
    rows<{ user_id: string }>('app_events?select=user_id&order=id&name=eq.purchase_completed'),
  ]);
  const week = Date.now() - 7 * day;
  const values = [
    joined.length,
    people([...events.filter((e) => e.name === 'app_open'), ...projects]),
    projects.filter((p) => Date.parse(p.created_at) >= week).length,
    people(events.filter((e) => e.name.endsWith('_shared'))),
    people(events.filter((e) => e.name === 'upgrade_viewed')),
    people(sales),
  ];
  fromDb.forEach((name, i) => (numbers[name] = values[i]));
} else {
  for (const name of fromDb) numbers[name] = 'needs key';
}

for (const [name, value] of Object.entries(numbers)) console.log(`${name.padEnd(34)}${value}`);
console.log(`Goal: ${GOAL.active} active people and ${GOAL.sales} sales in 90 days.`);

const line = (cells: (string | number)[]) => `${cells.map((c) => (/[",]/.test(String(c)) ? `"${c}"` : c)).join(',')}\n`;
if (!existsSync(FILE)) appendFileSync(FILE, line(Object.keys(numbers)));
appendFileSync(FILE, line(Object.values(numbers)));
