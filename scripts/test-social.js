// Admin → Social (server/social.js): the Zernio key kept sealed, admins only, the checks before
// a post, posting now and later, canceling, and what Zernio's answers turn into. Runs against a
// pretend Zernio, so nothing is ever posted.
//   node scripts/test-social.js
import assert from 'node:assert/strict';
import { createProfiles, memoryStore } from '../server/profiles.js';
import { createHub } from '../server/hub.js';
import { createAdminApi } from '../server/admin.js';
import { createSocial } from '../server/social.js';

const KEY = 'sk_test_0123456789abcdef0123456789abcdef';
const DEF = 'a'.repeat(24);
const LUMEN = 'b'.repeat(24);
const FB = 'c'.repeat(24);
const IG = 'd'.repeat(24);
const OTHER = 'e'.repeat(24);
const PROFILES = [
  { _id: DEF, name: 'Default', isDefault: true, accountCount: 1 },
  { _id: LUMEN, name: 'lumen_labs_atl', isDefault: false, accountCount: 2 },
];
const ACCOUNTS = {
  [LUMEN]: [{ _id: FB, platform: 'facebook', username: 'lumenlabsatl', isActive: true }, { _id: IG, platform: 'instagram', username: 'lumenceo', isActive: true }],
  [DEF]: [{ _id: OTHER, platform: 'twitter', username: 'someone', isActive: true }],
};

// A pretend Zernio that writes down every call.
function fakeZernio() {
  const calls = [];
  const posts = [];
  const next = { post: null }; // the next POST /posts answer, when a test wants a special one
  const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const path = u.pathname.replace('/api/v1', '');
    const h = opts.headers || {};
    const call = { method: opts.method || 'GET', path, query: Object.fromEntries(u.searchParams), auth: h.Authorization, idem: h['Idempotency-Key'], body: opts.body ? JSON.parse(opts.body) : null };
    calls.push(call);
    if (call.auth !== `Bearer ${KEY}`) return reply(401, { error: 'Invalid API key', code: 'invalid_api_key' });
    if (path === '/profiles') return reply(200, { profiles: PROFILES });
    if (path === '/accounts') return reply(200, { accounts: ACCOUNTS[call.query.profileId] || [], hasAnalyticsAccess: false });
    if (path === '/posts' && call.method === 'GET') return reply(200, { posts: posts.slice().reverse(), pagination: {} });
    if (path === '/media/presign') return reply(200, { uploadUrl: 'https://late-media.example.r2.cloudflarestorage.com/temp/x.jpg?sig=1', publicUrl: 'https://media.zernio.com/temp/x.jpg', expiresIn: 3600 });
    if (path === '/posts' && call.method === 'POST') {
      if (next.post) { const r = next.post; next.post = null; return reply(r.status, r.body); }
      const now = !!call.body.publishNow;
      const p = {
        _id: String(posts.length + 1).padStart(24, 'f'), content: call.body.content, status: now ? 'published' : 'scheduled', scheduledFor: call.body.scheduledFor || null,
        platforms: call.body.platforms.map((x) => ({ platform: x.platform, accountId: x.accountId, status: now ? 'published' : 'pending', platformPostUrl: now ? `https://${x.platform}.com/p/1` : null })),
      };
      posts.push(p);
      return reply(201, { message: 'Post created', post: p });
    }
    if (path.startsWith('/posts/') && call.method === 'DELETE') {
      const i = posts.findIndex((p) => p._id === path.slice('/posts/'.length));
      if (i < 0) return reply(404, { error: 'Not found' });
      if (posts[i].status === 'published') return reply(400, { error: 'Cannot delete published posts', code: 'invalid_resource_state' });
      posts.splice(i, 1);
      return reply(200, { message: 'Post deleted' });
    }
    return reply(404, { error: 'Not found' });
  }
  return { fetch, calls, posts, next };
}

{
  const clock = Date.parse('2026-11-29T20:00:00Z');
  const now = () => clock;
  const Z = fakeZernio();
  const store = memoryStore();
  const logs = [];
  const log = (m) => logs.push(String(m));
  const P = createProfiles({ store, now, log: () => {}, adminEmails: ['boss@example.com'] });
  const boss = await P.google({ sub: '1', name: 'Boss', email: 'boss@example.com' }, { name: 'Bossman' });
  const kid = await P.signup('Kiddo', '1234');
  const social = createSocial({ store, secret: 'postgres://db-secret', fetch: Z.fetch, now, log });
  const hub = createHub({ profiles: P, send: () => {}, close: () => {}, log: () => {} });
  const api = createAdminApi({ profiles: P, hub, social, log: () => {} });
  const A = (body) => api('social', { post: true, body, token: boss.token });
  const postCalls = () => Z.calls.filter((c) => c.path === '/posts' && c.method === 'POST').length;

  // admins only
  assert.equal((await api('social', { token: kid.token })).error, 'Admins only');
  assert.equal((await api('social', { post: true, token: kid.token, body: { do: 'connect', key: KEY } })).error, 'Admins only');
  assert.equal(Z.calls.length, 0, 'nobody else reaches Zernio');

  // not connected yet
  let s = await api('social', { token: boss.token });
  assert.ok(s.ok && s.connected === false);
  assert.equal((await A({ do: 'post', text: 'hi', accounts: [FB] })).error, 'Connect Zernio first');
  assert.equal((await A({ do: 'nope' })).error, 'Unknown action');

  // a wrong key is turned down and not kept
  assert.match((await A({ do: 'connect', key: 'short' })).error, /doesn't look like/);
  assert.match((await A({ do: 'connect', key: 'sk_wrong_0123456789abcdef' })).error, /didn't accept/);
  assert.equal(await store.getSetting('zernio'), null);

  // the right key: picks the Lumen profile, shows its accounts, never sends the key back
  s = await A({ do: 'connect', key: `  ${KEY}\n` });
  assert.ok(s.ok && s.connected && s.profile.name === 'lumen_labs_atl', 'the Lumen profile, not Default');
  assert.deepEqual(s.accounts.map((a) => a.platform), ['facebook', 'instagram']);
  assert.deepEqual(s.profiles.map((p) => p.name), ['Default', 'lumen_labs_atl']);
  assert.equal(s.keyEnd, KEY.slice(-4));
  assert.equal(s.by, 'Bossman');
  assert.ok(!JSON.stringify(s).includes(KEY), 'the key never goes back to the page');
  const saved = await store.getSetting('zernio');
  assert.ok(saved && !saved.includes(KEY) && !saved.includes(KEY.slice(3, 20)), 'kept sealed, not in plain text');
  assert.ok(!logs.join('\n').includes(KEY), 'and never logged');

  // a restarted server (same DATABASE_URL) still has it; a different secret can't open it
  assert.equal((await createSocial({ store, secret: 'postgres://db-secret', fetch: Z.fetch, now, log }).status()).connected, true);
  const lost = await createSocial({ store, secret: 'postgres://another', fetch: Z.fetch, now, log }).status();
  assert.ok(lost.ok && !lost.connected && lost.lost, "a key it can't open asks to be pasted again");

  // upload links
  assert.match((await A({ do: 'presign', name: 'a.exe', type: 'application/x-msdownload', size: 10 })).error, /photo/);
  assert.match((await A({ do: 'presign', name: 'big.mp4', type: 'video/mp4', size: 2 * 1024 ** 3 })).error, /1 GB/);
  const up = await A({ do: 'presign', name: 'Shot 1!.PNG', type: 'image/png', size: 1234 });
  assert.ok(up.ok && up.uploadUrl.startsWith('https://') && up.publicUrl === 'https://media.zernio.com/temp/x.jpg' && up.kind === 'image');
  assert.equal(Z.calls.at(-1).body.filename, 'Shot-1.png');
  const media = [{ kind: 'image', url: up.publicUrl }];

  // the checks before a post (none of these reach Zernio's post call)
  assert.match((await A({ do: 'post', text: 'hi', accounts: [] })).error, /at least one account/);
  assert.match((await A({ do: 'post', text: 'hi', accounts: [OTHER] })).error, /isn't on this profile/, "another profile's account can't be used");
  assert.match((await A({ do: 'post', text: 'hi', accounts: [IG] })).error, /Instagram needs a photo/);
  assert.match((await A({ do: 'post', text: 'x'.repeat(2201), accounts: [FB] })).error, /2200/);
  assert.match((await A({ do: 'post', text: '  ', accounts: [FB] })).error, /Write something/);
  assert.match((await A({ do: 'post', text: 'hi', accounts: [FB], media: [{ kind: 'image', url: 'https://evil.example.com/x.jpg' }] })).error, /again/);
  assert.match((await A({ do: 'post', text: 'hi', accounts: [FB], media: [media[0], media[0]] })).error, /One photo/);
  assert.match((await A({ do: 'post', text: 'hi', accounts: [FB], at: new Date(clock - 60_000).toISOString() })).error, /from now/, 'a time that passed would post at once');
  assert.match((await A({ do: 'post', text: 'hi', accounts: [FB], at: 'tomorrow-ish' })).error, /day and time/);
  assert.equal(postCalls(), 0, 'none of those reached Zernio');

  // post now, to both (a doubled id counts once)
  const r1 = await A({ do: 'post', text: '  Grid Down is live!\r\nPlay free  ', accounts: [FB, IG, FB], media, idem: 'abc12345-xyz' });
  assert.ok(r1.ok && r1.outcome === 'posted');
  const sent = Z.calls.at(-1);
  assert.deepEqual(sent.body.platforms, [{ platform: 'facebook', accountId: FB }, { platform: 'instagram', accountId: IG }]);
  assert.equal(sent.body.content, 'Grid Down is live!\nPlay free');
  assert.deepEqual(sent.body.mediaItems, [{ type: 'image', url: up.publicUrl }]);
  assert.equal(sent.body.publishNow, true);
  assert.equal(sent.idem, 'abc12345-xyz', "the page's key goes along, so a retry can't post twice");

  // later: an exact time, with the time zone
  const at = new Date(clock + 3 * 3600_000).toISOString();
  const r2 = await A({ do: 'post', text: 'Tonight 8pm', accounts: [FB], at, tz: 'America/New_York' });
  assert.ok(r2.ok && r2.outcome === 'scheduled' && r2.at === at);
  assert.equal(Z.calls.at(-1).body.scheduledFor, at);
  assert.equal(Z.calls.at(-1).body.timezone, 'America/New_York');
  assert.equal(Z.calls.at(-1).body.publishNow, undefined);
  assert.match(Z.calls.at(-1).idem, /^[0-9a-f-]{36}$/, 'no key from the page: a fresh one');
  assert.equal((await A({ do: 'post', text: 'x', accounts: [FB], at, tz: 'Mars/Base' })).ok, true, 'an unknown time zone falls back');
  assert.equal(Z.calls.at(-1).body.timezone, 'America/New_York');

  // the latest posts show up, newest first, and one that hasn't gone out can be canceled
  s = await api('social', { token: boss.token });
  assert.equal(s.posts.length, 3);
  assert.equal(s.posts[0].status, 'scheduled');
  assert.equal(s.posts[2].platforms[0].url, 'https://facebook.com/p/1');
  const c1 = await A({ do: 'cancel', id: s.posts[0].id });
  assert.ok(c1.ok && c1.posts.length === 2);
  assert.match((await A({ do: 'cancel', id: s.posts[2].id })).error, /already went out/);
  assert.equal((await A({ do: 'cancel', id: '../profiles' })).error, 'Bad request');

  // Zernio's answers: one app failed, a repeat, slow down, the same post again
  Z.next.post = {
    status: 207,
    body: {
      post: { _id: '9'.repeat(24), status: 'partial', platforms: [{ platform: 'facebook', status: 'published' }, { platform: 'instagram', status: 'failed', errorMessage: 'Aspect ratio' }] },
      platformResults: [{ platform: 'facebook', status: 'published', error: null }, { platform: 'instagram', status: 'failed', error: 'Aspect ratio' }],
    },
  };
  const r3 = await A({ do: 'post', text: 'two', accounts: [FB, IG], media });
  assert.ok(r3.ok && r3.outcome === 'partial');
  assert.deepEqual(r3.failed, [{ platform: 'Instagram', error: 'Aspect ratio' }]);
  Z.next.post = { status: 409, body: { error: 'Duplicate content', code: 'duplicate_content' } };
  assert.match((await A({ do: 'post', text: 'two', accounts: [FB] })).error, /already went out today/);
  Z.next.post = { status: 429, body: { error: 'Too many' } };
  assert.match((await A({ do: 'post', text: 'three', accounts: [FB] })).error, /slow down/);
  Z.next.post = { status: 200, body: { message: 'Post already exists (idempotent retry)', post: { _id: '8'.repeat(24), status: 'published', platforms: [] } } };
  assert.equal((await A({ do: 'post', text: 'four', accounts: [FB] })).outcome, 'again');
  Z.next.post = { status: 400, body: { error: 'Instagram video too long', code: 'invalid_field_value' } };
  assert.equal((await A({ do: 'post', text: 'five', accounts: [FB] })).error, 'Zernio: Instagram video too long');

  // pick another profile, then disconnect
  const pk = await A({ do: 'pick', profile: DEF });
  assert.ok(pk.ok && pk.profile.name === 'Default' && pk.accounts[0].platform === 'twitter');
  assert.equal((await A({ do: 'pick', profile: 'f'.repeat(24) })).error, 'That profile is gone. Tap Refresh.');
  const f = await A({ do: 'forget' });
  assert.ok(f.ok && !f.connected);
  assert.equal(await store.getSetting('zernio'), null);
  assert.equal((await api('social', { token: boss.token })).connected, false);
  assert.ok(!logs.join('\n').includes(KEY), 'the key was never logged');

  // a server without social posting says so
  const plain = createAdminApi({ profiles: P, hub, log: () => {} });
  assert.match((await plain('social', { token: boss.token })).error, /off/);
  console.log('ok  social: admins only, key sealed and never sent back, checks before posting, now and later, cancel, Zernio answers');
}

// A key Zernio stops taking (revoked in Zernio): the tab asks for a new one.
{
  const Z = fakeZernio();
  const store = memoryStore();
  const social = createSocial({ store, secret: 's', fetch: Z.fetch, log: () => {} });
  const admin = { name: 'Boss' };
  assert.ok((await social.act(admin, { do: 'connect', key: KEY })).connected);
  const dead = createSocial({ store, secret: 's', fetch: async () => ({ status: 401, ok: false, json: async () => ({ error: 'Invalid API key' }) }), log: () => {} });
  const s = await dead.status();
  assert.ok(s.ok && s.connected && s.bad && /turned the key down/.test(s.error));
  const down = createSocial({ store, secret: 's', fetch: async () => { throw new Error('ECONNRESET'); }, log: () => {} });
  assert.match((await down.status()).error, /Couldn't reach Zernio/);
  assert.match((await down.act(admin, { do: 'post', text: 'hi', accounts: [FB] })).error, /Couldn't reach Zernio/);
  console.log('ok  social: a revoked key and Zernio being down');
}

console.log('all social checks passed');
