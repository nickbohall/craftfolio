// Runs buffer.mts against a pretend Buffer:  npx tsx marketing/fake-buffer.test.mts
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let posts: any[] = [];
let uploads = 0;
const server = createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c.toString('latin1');
  const json = (o: object, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o));
  if (req.url!.startsWith('/printables/gone')) return json({}, 404);
  if (req.method === 'GET') return json({});
  assert.equal(req.headers.authorization, 'Bearer test-key');
  if (req.url === '/uploads') {
    assert.equal(Number(req.headers['upload-length']), body.length);
    return json({ id: `asset${++uploads}` }, 201);
  }
  const { query, variables: v } = JSON.parse(body);
  if (query.includes('createPost')) {
    posts.push({ ...v.input, status: 'scheduled' });
    return json({ data: { createPost: { post: { id: `post${posts.length}`, dueAt: 'soon' } } } });
  }
  if (query.includes('organizations')) return json({ data: { account: { organizations: [{ id: 'org' }] } } });
  if (query.includes('channels(')) return json({ data: { channels: [{ id: 'ch', service: 'pinterest' }] } });
  if (query.includes('boards')) return json({ data: { channel: { metadata: { boards: [{ serviceId: 'b1', name: 'Free printables' }] } } } });
  return json({ data: { posts: { edges: posts.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
}).listen(0);
await new Promise((r) => server.once('listening', r));
const at = `http://127.0.0.1:${(server.address() as any).port}`;
const dir = mkdtempSync(join(tmpdir(), 'pins-'));
const pin = (id: string, more = {}) => ({ id, title: id, caption: `caption ${id}`, path: '/', approved: true, ...more });
const pins = (list: object[]) => writeFileSync(join(dir, 'pins.json'), JSON.stringify(list));
const run = (...args: string[]) => new Promise<{ code: number; out: string }>((done) =>
  execFile(process.execPath, ['--import', 'tsx', 'marketing/buffer.mts', ...args], {
    env: { ...process.env, BUFFER_API: at, BUFFER_UPLOADS: `${at}/uploads`, SITE: at, BUFFER_API_KEY: 'test-key', PINTEREST_BOARD: 'Free printables', PINS_FILE: join(dir, 'pins.json'), SENT_FILE: join(dir, 'sent.json') },
  }, (e, out, err) => done({ code: e ? 1 : 0, out: out + err })));

pins([pin('gift-list'), pin('samples', { approved: false })]);
let r = await run();
assert.equal(posts.length, 0, 'a preview sends nothing');
assert.match(r.out, /would queue: gift-list/);
assert.match(r.out, /not approved yet: samples/);

r = await run('--send');
assert.equal(posts.length, 1, r.out);
assert.deepEqual(posts[0].assets, [{ image: { id: 'asset1' } }]);
assert.deepEqual(posts[0].metadata.pinterest, { title: 'gift-list', url: `${at}/?from=pinterest-gift-list`, boardServiceId: 'b1' });
await run('--send');
assert.equal(posts.length, 1, 'never sends twice');
writeFileSync(join(dir, 'sent.json'), '{}');
await run('--send');
assert.equal(posts.length, 1, 'never sends twice, even if our own list is lost');

pins([pin('samples', { path: '/printables/gone' })]);
r = await run('--send');
assert.equal(r.code, 1);
assert.match(r.out, /lead nowhere/);

posts = Array.from({ length: 10 }, (_, i) => ({ text: `old ${i}`, status: 'scheduled' }));
pins([pin('samples')]);
r = await run('--send');
assert.equal(posts.length, 10);
assert.match(r.out, /queue is full/);
assert.ok(existsSync(join(dir, 'sent.json')) && readFileSync(join(dir, 'sent.json')));
server.close();
console.log('ok');
