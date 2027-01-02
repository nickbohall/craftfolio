// Local stand-in for Supabase, used only for testing. Real Postgres (PGlite) runs the real
// migrations, grants and row-level security, and the real edge functions run in-process.
// Only Anthropic and RevenueCat responses are faked. Nothing here talks to the internet.
import { createServer, type IncomingMessage } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite, types } from '@electric-sql/pglite';
import { photoSvg, PHOTO_COUNT } from './photos';

const ROOT = resolve(__dirname, '..');
const PORT = Number(process.env.E2E_PORT ?? 4810);
const BASE = `http://localhost:${PORT}`;
const DIST = process.env.E2E_DIST ? resolve(process.env.E2E_DIST) : join(ROOT, 'e2e', 'dist');
const JWT_SECRET = 'local-test-only';
export const ANON_KEY = 'local-anon-key';
const SERVICE_KEY = 'local-service-key';

type Claims = { sub?: string; role: string; email?: string; exp?: number };
type Reply = { range?: string; status: number; body?: unknown; raw?: string | Buffer; type?: string };

// ---------------------------------------------------------------- database
// Return dates and numbers exactly as Postgres prints them.
const db = new PGlite({
  parsers: { [types.JSON]: (v: string) => v, [types.JSONB]: (v: string) => v },
});
const files = new Map<string, Buffer>();
const purchases = new Set<string>();
const scans: { userId?: string; at: number }[] = [];
const recoveries: string[] = [];
const recoveryCodes = new Map<string, string>(); // email -> the code the reset email would carry

// A bad signal, for the phone tests. off: nothing gets through; lost: changes are saved but the reply never arrives; slow: 3 s each.
let signal: 'on' | 'off' | 'lost' | 'slow' = 'on';

// Android can't draw SVG, so phone runs use JPEG copies made by e2e/phone/photos.mts.
const PHOTO_DIR = process.env.E2E_PHOTOS;
const photo = (n: number) => PHOTO_DIR ? readFileSync(join(PHOTO_DIR, `${n % PHOTO_COUNT}.jpg`)) : Buffer.from(photoSvg(n));

const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
const ident = (v: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(v)) throw new Error(`bad identifier: ${v}`);
  return `"${v}"`;
};

async function initDb() {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth; create schema storage;
    grant usage on schema public, auth, storage to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create table auth.users (
      id uuid primary key default gen_random_uuid(), email text unique, password text,
      raw_user_meta_data jsonb not null default '{}', email_confirmed_at timestamptz,
      created_at timestamptz not null default now());
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
    create table storage.objects (
      id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid,
      created_at timestamptz default now(), unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated, service_role;
    -- Created in the dashboard on the live project, so not in the migrations.
    create policy "photos_upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'project-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  `);
  const dir = join(ROOT, 'supabase', 'migrations');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, f), 'utf8'));
  }
  await db.exec(readFileSync(join(ROOT, 'supabase', 'seed.sql'), 'utf8'));
  // Also only present on the live project, not in the migrations.
  await db.exec(`create trigger on_auth_user_created after insert on auth.users
    for each row execute function public.handle_new_user();`);
}

/** Runs SQL the way PostgREST does: as the caller's role, with their claims, in one transaction. */
async function asCaller<T = any>(claims: Claims, sql: string): Promise<T[]> {
  const role = ['anon', 'authenticated', 'service_role'].includes(claims.role) ? claims.role : 'anon';
  return db.transaction(async (tx) => {
    await tx.exec(`select set_config('request.jwt.claims', ${lit(JSON.stringify(claims))}, true); set local role ${role};`);
    return (await tx.query<T>(sql)).rows;
  });
}
const asAdmin = async <T = any>(sql: string): Promise<T[]> => (await db.query<T>(sql)).rows;

// ---------------------------------------------------------------- tokens
const b64 = (v: string) => Buffer.from(v).toString('base64url');
const sign = (v: string) => createHmac('sha256', JWT_SECRET).update(v).digest('base64url');
function mint(user: any, ttl = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({
    sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, iat: now, exp: now + ttl, session_id: randomUUID(),
  }))}`;
  return `${head}.${sign(head)}`;
}
function readClaims(req: IncomingMessage): Claims {
  const token = (req.headers.authorization ?? '').replace(/^Bearer /i, '') || String(req.headers.apikey ?? '');
  if (token === SERVICE_KEY) return { role: 'service_role' };
  const [h, p, s] = token.split('.');
  if (!s || sign(`${h}.${p}`) !== s) return { role: 'anon' };
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString()) as Claims;
  if (claims.exp && claims.exp < Date.now() / 1000) throw { status: 401, body: { code: 'PGRST303', message: 'JWT expired' } };
  return claims;
}

// ---------------------------------------------------------------- auth API
const publicUser = (u: any) => ({
  id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
  email_confirmed_at: u.email_confirmed_at, created_at: u.created_at, updated_at: u.created_at,
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: typeof u.raw_user_meta_data === 'string' ? JSON.parse(u.raw_user_meta_data) : u.raw_user_meta_data, identities: [],
});
const refreshTokens = new Map<string, string>();
function session(user: any) {
  const refresh = randomUUID();
  refreshTokens.set(refresh, user.id);
  return {
    access_token: mint(user), token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: publicUser(user),
  };
}
const authError = (status: number, code: string, msg: string): Reply => ({ status, body: { code: status, error_code: code, msg } });
const findUser = async (email: string) => (await asAdmin(`select * from auth.users where email = ${lit(email.toLowerCase())}`))[0];

async function createUser(email: string, password: string, meta: object, confirmed: boolean) {
  const rows = await asAdmin(`insert into auth.users (email, password, raw_user_meta_data, email_confirmed_at)
    values (${lit(email.toLowerCase())}, ${lit(password)}, ${lit(JSON.stringify(meta))}, ${confirmed ? 'now()' : 'null'}) returning *`);
  return rows[0];
}

async function handleAuth(path: string, url: URL, method: string, body: any, claims: Claims): Promise<Reply> {
  if (path === 'signup') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email ?? '')) return authError(400, 'validation_failed', 'Unable to validate email address: invalid format');
    if ((body.password ?? '').length < 6) return authError(422, 'weak_password', 'Password should be at least 6 characters.');
    const existing = await findUser(body.email);
    // Like the live project: email confirmation is on, and existing addresses aren't revealed.
    if (existing) return { status: 200, body: { ...publicUser(existing), id: randomUUID() } };
    return { status: 200, body: publicUser(await createUser(body.email, body.password, body.data ?? {}, false)) };
  }
  if (path === 'token' && url.searchParams.get('grant_type') === 'password') {
    const user = await findUser(body.email ?? '');
    if (!user || user.password !== body.password) return authError(400, 'invalid_credentials', 'Invalid login credentials');
    if (!user.email_confirmed_at) return authError(400, 'email_not_confirmed', 'Email not confirmed');
    return { status: 200, body: session(user) };
  }
  if (path === 'token' && url.searchParams.get('grant_type') === 'refresh_token') {
    const id = refreshTokens.get(body.refresh_token);
    const user = id && (await asAdmin(`select * from auth.users where id = ${lit(id)}`))[0];
    return user ? { status: 200, body: session(user) } : authError(400, 'refresh_token_not_found', 'Invalid Refresh Token');
  }
  if (path === 'user') {
    let user = claims.sub && (await asAdmin(`select * from auth.users where id = ${lit(claims.sub)}`))[0];
    if (user && method === 'PUT' && body.password) {
      if (body.password.length < 6) return authError(422, 'weak_password', 'Password should be at least 6 characters.');
      if (body.password === user.password) return authError(422, 'same_password', 'New password should be different from the old password.');
      [user] = await asAdmin(`update auth.users set password = ${lit(body.password)} where id = ${lit(user.id)} returning *`);
    }
    return user ? { status: 200, body: publicUser(user) } : authError(403, 'user_not_found', 'User from sub claim in JWT does not exist');
  }
  if (path === 'logout') return { status: 204 };
  if (path === 'recover') {
    recoveries.push(body.email);
    if (await findUser(body.email)) recoveryCodes.set(body.email.toLowerCase(), String(100000 + Math.floor(Math.random() * 900000)));
    return { status: 200, body: {} };
  }
  if (path === 'verify' && body.type === 'recovery') { // each code works once
    const user = await findUser(body.email ?? '');
    if (!user || !body.token || recoveryCodes.get(user.email) !== body.token) return authError(403, 'otp_expired', 'Token has expired or is invalid');
    recoveryCodes.delete(user.email);
    return { status: 200, body: session(user) };
  }
  if (path === 'resend') return { status: 200, body: {} };
  if (path.startsWith('admin/users/') && method === 'DELETE') {
    if (claims.role !== 'service_role') return authError(403, 'not_admin', 'User not allowed');
    await asAdmin(`delete from auth.users where id = ${lit(path.split('/')[2])}`);
    return { status: 200, body: {} };
  }
  return authError(400, 'unsupported', `Not available in the test backend: ${path}`);
}

// ---------------------------------------------------------------- REST API (the PostgREST subset the app uses)
type Embed = { name: string; cols: string };
let relations: { child: string; parent: string; column: string }[] = [];

function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const c of s) {
    if (c === '(') depth++; if (c === ')') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  if (cur) out.push(cur);
  return out.map((v) => v.trim()).filter(Boolean);
}
function selectList(table: string, alias: string, select: string): string {
  return splitTop(select).map((part) => {
    const m = part.match(/^([a-z_]+)\((.*)\)$/s);
    if (!m) return part === '*' ? `${alias}.*` : `${alias}.${ident(part)}`;
    const embed: Embed = { name: m[1], cols: m[2] };
    const inner = `${alias}_${embed.name}`;
    const cols = selectList(embed.name, inner, embed.cols);
    const toOne = relations.find((r) => r.child === table && r.parent === embed.name);
    if (toOne) return `(select row_to_json(x) from (select ${cols} from public.${ident(embed.name)} ${inner} where ${inner}.id = ${alias}.${ident(toOne.column)}) x) as ${ident(embed.name)}`;
    const toMany = relations.find((r) => r.child === embed.name && r.parent === table);
    if (!toMany) throw { status: 400, body: { code: 'PGRST200', message: `Could not find a relationship between '${table}' and '${embed.name}'` } };
    return `(select coalesce(json_agg(x), '[]') from (select ${cols} from public.${ident(embed.name)} ${inner} where ${inner}.${ident(toMany.column)} = ${alias}.id) x) as ${ident(embed.name)}`;
  }).join(', ');
}
function where(params: URLSearchParams, alias: string): string {
  const reserved = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);
  const ops: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' };
  const conds: string[] = [];
  for (const [col, value] of params) {
    if (reserved.has(col)) continue;
    let v = value, not = false;
    if (v.startsWith('not.')) { not = true; v = v.slice(4); }
    const dot = v.indexOf('.'); const op = v.slice(0, dot); const arg = v.slice(dot + 1);
    const c = `${alias}.${ident(col)}`;
    let cond: string;
    if (op === 'is') cond = `${c} is ${['null', 'true', 'false'].includes(arg) ? arg : 'null'}`;
    else if (op === 'in') {
      const items = splitTop(arg.slice(1, -1)).map((i) => lit(i.replace(/^"|"$/g, '')));
      cond = items.length ? `${c} in (${items.join(',')})` : 'false';
    } else if (ops[op]) cond = `${c} ${ops[op]} ${lit(arg)}`;
    else throw { status: 400, body: { code: 'PGRST100', message: `test backend: unsupported filter ${col}=${value}` } };
    conds.push(not ? `not (${cond})` : cond);
  }
  return conds.length ? ` where ${conds.join(' and ')}` : '';
}
async function handleRest(table: string, url: URL, req: IncomingMessage, body: any, claims: Claims): Promise<Reply> {
  if (table.startsWith('rpc/')) {
    const args = Object.entries(body ?? {}).map(([k, v]) => `${ident(k)} => ${v === null ? 'null' : lit(String(v))}`).join(', ');
    const fn = table.slice(4);
    const [meta] = await asAdmin(`select proretset as set from pg_proc where proname = ${lit(fn)} and pronamespace = 'public'::regnamespace`);
    const rows = await asCaller(claims, meta?.set
      ? `select coalesce(json_agg(z), '[]')::text as j from public.${ident(fn)}(${args}) z`
      : `select to_json(public.${ident(fn)}(${args}))::text as j`);
    return { status: 200, raw: rows[0].j || 'null', type: 'application/json' };
  }
  const q = url.searchParams; const t = `public.${ident(table)}`;
  if (req.method === 'HEAD') { // a count: the number comes back in a header
    const [{ n }] = await asCaller(claims, `select count(*)::int as n from ${t} r${where(q, 'r')}`);
    return { status: 200, range: `*/${n}` };
  }
  const wantsRows = req.method === 'GET' || String(req.headers.prefer ?? '').includes('return=representation');
  const cols = wantsRows ? selectList(table, 'r', q.get('select') ?? '*') : '';
  let sql: string;
  if (req.method === 'GET') {
    const order = q.get('order')?.split(',').map((o) => {
      const [c, dir] = o.split('.');
      return `r.${ident(c)} ${dir === 'desc' ? 'desc' : 'asc'}`;
    }).join(', ');
    sql = `select ${cols} from ${t} r${where(q, 'r')}${order ? ` order by ${order}` : ''}${q.get('limit') ? ` limit ${Number(q.get('limit'))}` : ''}${q.get('offset') ? ` offset ${Number(q.get('offset'))}` : ''}`;
  } else {
    let write: string;
    if (req.method === 'POST') {
      const rows = Array.isArray(body) ? body : [body];
      if (!rows.length) return { status: 201, body: wantsRows ? [] : undefined };
      const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].map(ident).join(', ');
      write = `insert into ${t} as r (${keys}) select ${keys} from json_populate_recordset(null::${t}, ${lit(JSON.stringify(rows))})`;
    } else if (req.method === 'PATCH') {
      const keys = Object.keys(body);
      if (!keys.length) return { status: 204 };
      write = `update ${t} r set ${keys.map((k) => `${ident(k)} = p.${ident(k)}`).join(', ')} from json_populate_record(null::${t}, ${lit(JSON.stringify(body))}) p${where(q, 'r')}`;
    } else {
      if (req.method !== 'DELETE') return { status: 405, body: { message: `test backend: unsupported method ${req.method}` } };
      write = `delete from ${t} r${where(q, 'r')}`;
    }
    if (!wantsRows) { await asCaller(claims, write); return { status: req.method === 'POST' ? 201 : 204 }; }
    sql = `with r as (${write} returning r.*) select ${cols} from r`;
  }
  const inner = sql.startsWith('with ') ? sql.replace(/ select (?=[^]*$)/, ' select ') : sql;
  const wrapped = sql.startsWith('with ')
    ? inner.replace(/returning r\.\*\) select ([^]*) from r$/, (_m, c) => `returning r.*) select coalesce(json_agg(z), '[]')::text as j, count(*)::int as n from (select ${c} from r) z`)
    : `select coalesce(json_agg(z), '[]')::text as j, count(*)::int as n from (${inner}) z`;
  const [{ j, n }] = await asCaller(claims, wrapped);
  if (String(req.headers.accept ?? '').includes('vnd.pgrst.object')) {
    if (n !== 1) return { status: 406, body: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: `The result contains ${n} rows`, hint: null } };
    return { status: req.method === 'POST' ? 201 : 200, raw: JSON.stringify(JSON.parse(j)[0]), type: 'application/json' };
  }
  return { status: req.method === 'POST' ? 201 : 200, raw: j, type: 'application/json' };
}

// ---------------------------------------------------------------- storage API
async function handleStorage(path: string, method: string, raw: Buffer, body: any, claims: Claims): Promise<Reply> {
  const pub = path.match(/^object\/public\/(.+)$/);
  if (pub && method === 'GET') {
    const f = files.get(decodeURIComponent(pub[1]));
    if (!f) return { status: 404, body: { error: 'not_found', message: 'Object not found' } };
    return { status: 200, raw: f, type: f.subarray(0, 4).toString() === '<svg' ? 'image/svg+xml' : 'image/jpeg' };
  }
  const list = path.match(/^object\/list\/([^/]+)$/);
  if (list) { // one level, with each subfolder as a single entry that has no id
    const prefix = body.prefix ? `${body.prefix}/` : '';
    const rows = await asCaller(claims, `select min(case when rest not like '%/%' then id::text end) as id, split_part(rest, '/', 1) as name, min(created_at) as created_at
      from (select id, created_at, substr(name, ${prefix.length + 1}) as rest from storage.objects
        where bucket_id = ${lit(list[1])} and starts_with(name, ${lit(prefix)})) o
      group by 2 order by 2 limit ${Number(body.limit ?? 100)} offset ${Number(body.offset ?? 0)}`);
    return { status: 200, body: rows };
  }
  const obj = path.match(/^object\/([^/]+)(?:\/(.+))?$/);
  if (obj && method === 'POST' && obj[2]) {
    const name = decodeURIComponent(obj[2]);
    await asCaller(claims, `insert into storage.objects (bucket_id, name, owner) values (${lit(obj[1])}, ${lit(name)}, auth.uid())`);
    files.set(`${obj[1]}/${name}`, raw);
    return { status: 200, body: { Id: randomUUID(), Key: `${obj[1]}/${name}` } };
  }
  if (obj && ['GET', 'PUT'].includes(method) && obj[2]) {
    const name = decodeURIComponent(obj[2]); const key = `${obj[1]}/${name}`;
    const rows = await asCaller(claims, method === 'GET'
      ? `select id from storage.objects where bucket_id = ${lit(obj[1])} and name = ${lit(name)}`
      : `update storage.objects set name = name where bucket_id = ${lit(obj[1])} and name = ${lit(name)} returning id`);
    if (!rows.length || !files.has(key)) return { status: 400, body: { error: 'not_found', message: 'Object not found' } };
    if (method === 'GET') return { status: 200, raw: files.get(key)!, type: 'image/jpeg' };
    files.set(key, raw);
    return { status: 200, body: { Id: rows[0].id, Key: key } };
  }
  if (obj && method === 'DELETE') {
    const names: string[] = body.prefixes ?? [];
    if (!names.length) return { status: 200, body: [] };
    const rows = await asCaller(claims, `delete from storage.objects where bucket_id = ${lit(obj[1])} and name in (${names.map(lit).join(',')}) returning id, name`);
    rows.forEach((r) => files.delete(`${obj[1]}/${r.name}`));
    return { status: 200, body: rows };
  }
  return { status: 400, body: { message: `test backend: unsupported storage call ${method} ${path}` } };
}

// ---------------------------------------------------------------- edge functions (the real source, run in Node)
const functions = new Map<string, (req: Request) => Promise<Response>>();
const realFetch = globalThis.fetch;
const DEFAULT_SCAN = {
  brand: 'Cascade', name: '220', color_name: 'Aran', color_code: '8010', material_type: 'yarn',
  fiber_content: '100% Peruvian Highland Wool', yarn_weight: 'Worsted (4)', needle_size_mm: 5, needle_size_us: 'US 8',
};
let nextScan: { status: number; text: string } | null = null;

globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input?.url ?? input);
  if (url.startsWith(BASE)) return realFetch(input, init);
  if (url.startsWith('https://api.anthropic.com/')) {
    scans.push({ at: Date.now() });
    const reply = nextScan ?? { status: 200, text: JSON.stringify(DEFAULT_SCAN) };
    nextScan = null;
    return new Response(JSON.stringify({ content: [{ type: 'text', text: reply.text }] }), { status: reply.status });
  }
  if (url.startsWith('https://api.revenuecat.com/v1/subscribers/')) {
    const id = decodeURIComponent(url.split('/').pop()!);
    const entitlements = purchases.has(id) ? { premium: { expires_date: null } } : {};
    return new Response(JSON.stringify({ subscriber: { entitlements } }));
  }
  throw new Error(`Test backend blocked a request to ${url}`);
}) as typeof fetch;

async function loadFunctions() {
  const env: Record<string, string> = {
    SUPABASE_URL: BASE, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    ANTHROPIC_API_KEY: 'fake', REVENUECAT_API_KEY: 'fake', REVENUECAT_WEBHOOK_SECRET: 'fake-webhook-secret',
  };
  const out = join(ROOT, 'e2e', '.tmp', String(PORT));
  mkdirSync(out, { recursive: true });
  const dir = join(ROOT, 'supabase', 'functions');
  for (const name of readdirSync(dir)) {
    const source = join(dir, name, 'index.ts');
    if (!existsSync(source)) continue;
    let handler: any;
    (globalThis as any).Deno = { env: { get: (k: string) => env[k] }, serve: (h: any) => { handler = h; } };
    const file = join(out, `${name}.ts`);
    writeFileSync(file, readFileSync(source, 'utf8').replace(/https:\/\/esm\.sh\/@supabase\/supabase-js@2/g, '@supabase/supabase-js'));
    await import(pathToFileURL(file).href);
    functions.set(name, handler);
  }
}

// ---------------------------------------------------------------- test controls
async function seedDemo(userId: string, count: number) {
  const crafts = Object.fromEntries((await asAdmin(`select id, name from craft_types`)).map((c) => [c.name, c.id]));
  const demo = [
    ['Granny square blanket', 'Crochet', 'Mom', 'completed', 42], ['Raglan sweater', 'Knitting', 'Me', 'in_progress', 18],
    ['Dahlia hoop', 'Embroidery', 'Priya', 'completed', 11], ['Taco luggage tag', 'Needlepoint', 'Sam', 'completed', 6],
    ['Speckled mug set', 'Ceramics', 'Grandpa Lou', 'completed', 9], ['Log cabin quilt for the guest room', 'Quilting', null, 'not_started', null],
    ['Resin wildflower coasters', 'Resin', 'Jess', 'completed', 4], ['Linen market tote', 'Sewing', 'Me', 'abandoned', 3],
  ] as const;
  for (let i = 0; i < count; i++) {
    const [title, craft, madeFor, status, hours] = demo[i % demo.length];
    const [p] = await asAdmin(`insert into projects (user_id, title, craft_type_id, made_for, status, hours_logged, date_started, date_completed, technique_notes, pattern_name, pattern_designer, created_at)
      values (${lit(userId)}, ${lit(i < demo.length ? title : `${title} ${i + 1}`)}, ${crafts[craft] ? lit(crafts[craft]) : 'null'}, ${madeFor ? lit(madeFor) : 'null'}, ${lit(status)}, ${hours ?? 'null'},
      '2026-09-01', ${status === 'completed' ? "'2026-11-14'" : 'null'}, 'Went up a needle size for the border. Block it wet, not steamed.', 'Weekend Classic', 'Studio Pattern Co', now() - interval '${i} days') returning id`);
    const shots = i % 3 === 0 ? 3 : 1;
    for (let s = 0; s < shots; s++) {
      const name = `${userId}/seed-${i}-${s}.jpg`;
      files.set(`project-photos/${name}`, photo(i + s));
      await asAdmin(`insert into storage.objects (bucket_id, name, owner) values ('project-photos', ${lit(name)}, ${lit(userId)})`);
      await asAdmin(`insert into project_photos (project_id, storage_url, is_cover, sort_order) values (${lit(p.id)}, ${lit(`${BASE}/storage/v1/object/public/project-photos/${name}`)}, ${s === 0}, ${s})`);
    }
    if (i < 3) {
      const [m] = await asAdmin(`insert into materials (user_id, material_type, brand, name, color_name, color_code, fiber_content, yarn_weight, is_favorited, quantity_in_stash, stash_unit) values
        (${lit(userId)}, 'yarn', 'Cascade', '220', ${lit(['Aran', 'Dusty Rose', 'Lake Chelan'][i])}, ${lit(String(8010 + i))}, '100% wool', 'Worsted (4)', ${i === 0}, ${i + 2.5}, 'skeins') returning id`);
      await asAdmin(`insert into project_materials (project_id, material_id, quantity_used) values (${lit(p.id)}, ${lit(m.id)}, '2 skeins')`);
    }
  }
  if (count) await asAdmin(`insert into materials (user_id, material_type, brand, color_name, color_code, is_favorited, quantity_in_stash, stash_unit, needle_type, needle_size_mm, needle_material) values
    (${lit(userId)}, 'thread/floss', 'DMC', 'Christmas Red', '321', true, 4, 'cards', null, null, null),
    (${lit(userId)}, 'needle', null, null, null, false, 0, null, 'circular', 4, 'bamboo'),
    (${lit(userId)}, 'fabric', 'Robert Kaufman', 'Flax', null, false, 2.5, 'yards', null, null, null)`);
}

async function handleTest(path: string, url: URL, body: any): Promise<Reply> {
  if (path === 'health') return { status: 200, body: { ok: true } };
  if (path === 'user') { // make a confirmed account; { email?, password?, name?, paid?, projects?, new? }
    const email = body.email ?? `t-${randomUUID().slice(0, 8)}@example.test`;
    const password = body.password ?? 'test-password';
    const user = await createUser(email, password, { display_name: body.name ?? 'Robin Tester' }, true);
    if (!body.new) await asAdmin(`update public.users set created_at = now() - interval '30 days', onboarded_at = now() where id = ${lit(user.id)}`);
    if (body.paid) { purchases.add(user.id); await asAdmin(`update public.users set is_paid = true where id = ${lit(user.id)}`); }
    await seedDemo(user.id, Number(body.projects ?? 0));
    return { status: 200, body: { id: user.id, email, password } };
  }
  if (path === 'confirm') { await asAdmin(`update auth.users set email_confirmed_at = now() where email = ${lit(body.email.toLowerCase())}`); return { status: 200, body: {} }; }
  if (path === 'purchase') { purchases.add(body.userId); return { status: 200, body: {} }; }
  if (path === 'entitled') return { status: 200, body: { active: purchases.has(url.searchParams.get('userId') ?? '') } };
  if (path === 'next-scan') { nextScan = { status: body.status ?? 200, text: body.text ?? '' }; return { status: 200, body: {} }; }
  if (path === 'signal') { signal = body.mode; return { status: 200, body: {} }; }
  if (path === 'files') return { status: 200, body: [...files.keys()].filter((k) => k.includes(url.searchParams.get('userId') ?? '')) };
  if (path === 'recovery-code') return { status: 200, body: { code: recoveryCodes.get(body.email.toLowerCase()) ?? null } };
  if (path === 'recoveries') return { status: 200, body: recoveries };
  if (path === 'sql') return { status: 200, body: await asAdmin(body.sql) }; // inspect state directly
  return { status: 404, body: { message: 'unknown test control' } };
}

// ---------------------------------------------------------------- HTTP
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json', '.ico': 'image/x-icon' };

function pgError(e: any): Reply {
  if (e?.status) return e;
  const code = e?.code ?? 'XX000';
  const status = code === '42501' ? 403 : code === '23505' || code === '23503' ? 409 : /^(22|23|42|P0)/.test(code) ? 400 : 500;
  if (status === 500) console.error(e);
  return { status, body: { code, message: e?.message ?? String(e), details: e?.detail ?? null, hint: e?.hint ?? null } };
}

async function main() {
  await initDb();
  relations = await asAdmin(`select c.relname as child, p.relname as parent, a.attname as column
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
    join pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1]
    where k.contype = 'f' and c.relnamespace = 'public'::regnamespace and p.relnamespace = 'public'::regnamespace`);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', BASE);
    const send = (r: Reply) => {
      const payload = r.raw ?? (r.body === undefined ? undefined : JSON.stringify(r.body));
      res.writeHead(r.status, { ...(r.range && { 'content-range': r.range, 'access-control-expose-headers': 'content-range' }), 'content-type': r.type ?? 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
      res.end(payload);
    };
    const began = Date.now();
    if (process.env.E2E_LOG) res.on('close', () => appendFileSync(process.env.E2E_LOG!, `${new Date(began).toISOString().slice(11, 23)} ${req.method} ${req.url?.slice(0, 160)} ${res.writableFinished ? res.statusCode : 'cut off'} ${Date.now() - began} ms\n`));
    try {
      if (req.method === 'OPTIONS') return send({ status: 200, body: {} });
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const raw = Buffer.concat(chunks);
      const isJson = String(req.headers['content-type'] ?? '').includes('json');
      const body = isJson && raw.length ? JSON.parse(raw.toString()) : {};
      const p = url.pathname;
      if (signal !== 'on' && !p.startsWith('/test/')) {
        if (signal === 'off') return void req.socket.destroy();
        if (signal === 'slow') await new Promise((done) => setTimeout(done, 3000));
        if (signal === 'lost' && p.startsWith('/rest/') && req.method !== 'GET' && req.method !== 'HEAD') res.writeHead = () => { req.socket.destroy(); return res; };
      }
      if (p.startsWith('/auth/v1/')) return send(await handleAuth(p.slice(9), url, req.method!, body, readClaims(req)));
      if (p.startsWith('/rest/v1/')) return send(await handleRest(p.slice(9), url, req, body, readClaims(req)));
      if (p.startsWith('/storage/v1/')) return send(await handleStorage(p.slice(12), req.method!, raw, body, readClaims(req)));
      if (p.startsWith('/functions/v1/')) {
        const fn = functions.get(p.slice(14));
        if (!fn) return send({ status: 404, body: { message: 'function not found' } });
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const r = await fn(new Request(url, { method: req.method, headers, body: req.method === 'GET' ? undefined : raw }));
        return send({ status: r.status, raw: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') ?? undefined });
      }
      if (p.startsWith('/test/photos/')) return send({ status: 200, raw: photo(Number(p.split('/').pop()) % PHOTO_COUNT), type: PHOTO_DIR ? 'image/jpeg' : 'image/svg+xml' });
      if (p.startsWith('/test/')) return send(await handleTest(p.slice(6), url, body));
      let file = join(DIST, decodeURIComponent(p));
      if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
      if (!existsSync(file)) return send({ status: 404, body: { message: 'App not built. Run: npm run e2e:build' } });
      // Builds share a cache, so the address inside may be any test port; serve it for the port this copy runs on.
      if (extname(file) === '.js') return send({ status: 200, raw: readFileSync(file, 'utf8').replace(/http:\/\/localhost:48\d\d/g, BASE), type: MIME['.js'] });
      return send({ status: 200, raw: readFileSync(file), type: MIME[extname(file)] ?? 'application/octet-stream' });
    } catch (e) {
      send(pgError(e));
    }
  });
  await loadFunctions();
  server.keepAliveTimeout = 600_000; // the usual 5 s can close a connection just as a test uses it again
  server.listen(PORT, () => console.log(`Craftfolio test app and backend: ${BASE}`));
}
main().catch((e) => { console.error(e); process.exit(1); });
