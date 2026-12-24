// Puts approved pins in the Buffer queue. Shows what it would do unless --send is given.
//   npx tsx --env-file=marketing/.env marketing/buffer.mts [--send]
// Needs BUFFER_API_KEY and PINTEREST_BOARD (the board's name) in marketing/.env.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Pin = { id: string; title: string; caption: string; path: string; approved?: boolean };
type Post = { text: string; status: string };

const API = process.env.BUFFER_API ?? 'https://api.buffer.com';
const UPLOADS = process.env.BUFFER_UPLOADS ?? 'https://uploads.buffer.com/uploads';
const SITE = process.env.SITE ?? 'https://getcraftfolio.com';
const PINS = process.env.PINS_FILE ?? 'marketing/pins.json';
const SENT = process.env.SENT_FILE ?? 'marketing/sent.json';
const QUEUE_SIZE = 10; // Buffer's free plan, per channel

const key = process.env.BUFFER_API_KEY;
const boardName = process.env.PINTEREST_BOARD;
if (!key || !boardName) throw new Error('Add BUFFER_API_KEY and PINTEREST_BOARD to marketing/.env');
const auth = { Authorization: `Bearer ${key}` };

async function ask<T>(query: string, variables: object = {}): Promise<T> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.errors?.length) {
    throw new Error(`Buffer said ${res.status}: ${body?.errors?.[0]?.message ?? 'no details'}`);
  }
  return body.data;
}

async function posts(organizationId: string, channelId: string): Promise<Post[]> {
  const all: Post[] = [];
  for (let after: string | null = null; ; ) {
    const { posts: page }: any = await ask(
      `query($o: OrganizationId!, $c: ChannelId!, $after: String) {
        posts(first: 50, after: $after, input: { organizationId: $o, filter: { channelIds: [$c] } }) {
          edges { node { text status } } pageInfo { endCursor hasNextPage } } }`,
      { o: organizationId, c: channelId, after },
    );
    all.push(...page.edges.map((e: { node: Post }) => e.node));
    if (!page.pageInfo.hasNextPage) return all;
    after = page.pageInfo.endCursor;
  }
}

async function upload(file: string, organizationId: string): Promise<string> {
  const bytes = readFileSync(file);
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  const res = await fetch(UPLOADS, {
    method: 'POST',
    headers: {
      ...auth,
      'Tus-Resumable': '1.0.0',
      'Content-Type': 'application/offset+octet-stream',
      'Upload-Length': String(bytes.length),
      'Upload-Metadata': `filename ${b64(file.split('/').pop()!)},organizationId ${b64(organizationId)}`,
    },
    body: bytes,
  });
  const asset = await res.json().catch(() => null);
  if (!res.ok || !asset?.id) throw new Error(`Buffer didn't take ${file} (${res.status})`);
  return asset.id;
}

const send = process.argv.includes('--send');
const pins: Pin[] = JSON.parse(readFileSync(PINS, 'utf8'));
const sent: Record<string, string> = existsSync(SENT) ? JSON.parse(readFileSync(SENT, 'utf8')) : {};
const link = (p: Pin) => `${SITE}${p.path}?from=pinterest-${p.id}`;

const { account }: any = await ask('{ account { organizations { id } } }');
let found: { org: string; channel: string } | undefined;
for (const { id } of account.organizations) {
  const { channels }: any = await ask('query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id service } }', { o: id });
  const pinterest = channels.find((c: { service: string }) => c.service === 'pinterest');
  if (pinterest) found = { org: id, channel: pinterest.id };
}
if (!found) throw new Error('No Pinterest account is connected in Buffer');
const { org, channel } = found;

const { channel: details }: any = await ask(
  'query($c: ChannelId!) { channel(input: { id: $c }) { metadata { ... on PinterestMetadata { boards { serviceId name } } } } }',
  { c: channel },
);
const boards: { serviceId: string; name: string }[] = details.metadata?.boards ?? [];
const board = boards.find((b) => b.name === boardName);
if (!board) throw new Error(`No board called "${boardName}". Boards: ${boards.map((b) => b.name).join(', ') || 'none'}`);

// Buffer's own list is checked too, in case a reply was lost after a pin was saved.
const known = await posts(org, channel);
let room = QUEUE_SIZE - known.filter((p) => p.status === 'scheduled').length;
const waiting = pins.filter((p) => !sent[p.id] && !known.some((k) => k.text === p.caption));
for (const p of waiting.filter((p) => !p.approved)) console.log(`not approved yet: ${p.id}`);

for (const p of waiting.filter((p) => p.approved)) {
  if (room <= 0) {
    console.log('The queue is full. Run this again after some pins go out.');
    break;
  }
  if (p.caption.length > 500 || p.title.length > 100) throw new Error(`${p.id}: the caption or title is too long for Pinterest`);
  const page = await fetch(link(p));
  if (!page.ok) throw new Error(`${p.id}: ${link(p)} gives ${page.status}, so the pin would lead nowhere`);
  if (!send) {
    console.log(`would queue: ${p.id} -> ${link(p)}`);
    room--;
    continue;
  }
  const asset = await upload(`marketing/out/pins/${p.id}.png`, org);
  const { createPost }: any = await ask(
    `mutation($input: CreatePostInput!) { createPost(input: $input) {
      ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`,
    {
      input: {
        text: p.caption, channelId: channel, schedulingType: 'automatic', mode: 'addToQueue',
        assets: [{ image: { id: asset } }],
        metadata: { pinterest: { title: p.title, url: link(p), boardServiceId: board.serviceId } },
      },
    },
  );
  if (!createPost.post) throw new Error(`${p.id}: ${createPost.message}`);
  sent[p.id] = createPost.post.id;
  writeFileSync(SENT, `${JSON.stringify(sent, null, 2)}\n`);
  console.log(`queued: ${p.id} for ${createPost.post.dueAt}`);
  room--;
}
if (!send) console.log('Nothing was sent. Add --send to queue these.');
