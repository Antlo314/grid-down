// Admin → Social: post to the Lumen Labs social accounts (Facebook, Instagram, …) through
// Zernio (zernio.com, a social media API). The admin pastes a Zernio API key once. This server
// keeps it in the database, sealed with a key made from DATABASE_URL, and never sends it back to
// a page. server/admin.js checks the caller is an admin before anything here runs.
//
//   status()             connected? which Zernio profile, its accounts, the latest posts
//   act(admin, body)     body.do is one of
//     connect { key }                          check the key with Zernio, then keep it
//     forget                                   remove the key from this server
//     pick { profile }                         post as another Zernio profile
//     presign { name, type, size }             an upload link for one photo or video
//     post { text, accounts, media, at, tz, idem }   post now (no at) or at a time (ISO)
//     cancel { id }                            drop a post that hasn't gone out yet
//
// Photos and videos go from the admin's phone straight to Zernio's storage (presign gives the
// link), so a big video never passes through this server.

import crypto from 'node:crypto';

const API = 'https://zernio.com/api/v1';
const SETTING = 'zernio';
// What the page may upload, and what Zernio calls it in a post. (The page turns other photos,
// like iPhone HEIC or tall screenshots, into a JPG that Instagram takes.)
export const UPLOAD_TYPES = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image',
  'video/mp4': 'video', 'video/quicktime': 'video', 'video/webm': 'video', 'video/x-m4v': 'video',
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-m4v': 'm4v' };
export const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB
export const MAX_TEXT = 2200; // Instagram's caption limit, the tightest of the usual ones
// Platforms that won't take a post without a photo or video.
const NEEDS_MEDIA = new Set(['instagram', 'tiktok', 'youtube', 'pinterest', 'snapchat']);
const NAMES = {
  facebook: 'Facebook', instagram: 'Instagram', twitter: 'X', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube',
  linkedin: 'LinkedIn', bluesky: 'Bluesky', pinterest: 'Pinterest', reddit: 'Reddit', googlebusiness: 'Google Business',
  telegram: 'Telegram', snapchat: 'Snapchat', discord: 'Discord', slack: 'Slack', whatsapp: 'WhatsApp',
};
export const platformName = (p) => NAMES[p] || String(p || 'that app').replace(/^./, (c) => c.toUpperCase());
const OID = /^[a-f0-9]{24}$/;

const fail = (error, extra = {}) => ({ ok: false, error, ...extra });
const httpsUrl = (u, max = 4000) => (typeof u === 'string' && /^https:\/\//i.test(u) && u.length <= max ? u : null);
const cleanText = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

// AES-256-GCM with a key made from a server secret (DATABASE_URL). A copy of the table on its
// own (a backup, a dump) doesn't give the API key away.
function sealer(secret) {
  const k = crypto.createHash('sha256').update(`griddown-settings|${secret}`).digest();
  return {
    seal(text) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', k, iv);
      const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
      return ['v1', iv.toString('base64url'), enc.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
    },
    open(s) {
      try {
        const [v, iv, enc, tag] = String(s || '').split('.');
        if (v !== 'v1') return null;
        const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'));
        d.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
      } catch { return null; }
    },
  };
}

// What to tell the admin when Zernio says no. r = { status, j } (status 0: no answer).
function zMessage(r, what = 'That') {
  const j = r.j || {};
  const said = typeof j.error === 'string' ? j.error : typeof j.message === 'string' ? j.message : '';
  const code = String(j.code || '');
  if (r.status === 0) return "Couldn't reach Zernio. Try again in a minute.";
  if (r.status === 401) return 'Zernio turned the key down. Make a new key in Zernio and paste it here again.';
  if (code === 'ACCOUNT_DISCONNECTED') return 'That account needs reconnecting in Zernio first.';
  if (code === 'idempotency_conflict') return 'Zernio is still working on that post. Tap Refresh in a minute.';
  if (r.status === 409) return 'That exact post already went out today. Change the words a little.';
  if (r.status === 429) return 'Zernio says slow down. Try again in a few minutes.';
  if (r.status >= 500) return 'Zernio is having trouble right now. Try again soon.';
  return said ? `Zernio: ${said.slice(0, 240)}` : `${what} didn't work (Zernio said ${r.status}).`;
}

const acctView = (a) => ({
  id: String(a._id || ''),
  platform: String(a.platform || ''),
  username: String(a.username || a.displayName || ''),
  name: String(a.displayName || a.username || ''),
  url: httpsUrl(a.profileUrl, 600),
  ready: a.isActive !== false && !a.needsReconnection,
});

const postView = (p) => ({
  id: String(p._id || ''),
  text: String(p.content || '').slice(0, 300),
  status: String(p.status || ''),
  at: p.scheduledFor || null,
  created: p.createdAt || null,
  platforms: (Array.isArray(p.platforms) ? p.platforms : []).map((x) => ({
    platform: String(x.platform || ''),
    username: String(x.username || (x.accountId && typeof x.accountId === 'object' ? x.accountId.username || '' : '')),
    status: String(x.status || ''),
    url: httpsUrl(x.platformPostUrl, 600),
    error: x.errorMessage ? String(x.errorMessage).slice(0, 200) : '',
  })),
});

// The profile to post as: the one picked before, else one named like Lumen, else the only one,
// else the busiest that isn't Zernio's "Default".
function pickProfile(list, current) {
  if (current) { const p = list.find((x) => x._id === current); if (p) return p; }
  return list.find((p) => /lumen/i.test(p.name || ''))
    || (list.length === 1 ? list[0] : null)
    || list.filter((p) => !p.isDefault).sort((a, b) => (b.accountCount || 0) - (a.accountCount || 0))[0]
    || list[0] || null;
}

export function createSocial({ store, secret = '', fetch: fetchFn = globalThis.fetch, now = () => Date.now(), log = console.log, api = API } = {}) {
  const box = sealer(secret || crypto.randomBytes(32).toString('hex'));
  // undefined: not read yet. null: not connected. { lost: true }: a saved key this server can't
  // open (DATABASE_URL changed). Else { key, end, profile, name, t, by }.
  let cache;

  async function conn() {
    if (cache !== undefined) return cache;
    const raw = await store.getSetting(SETTING);
    if (!raw) return (cache = null);
    let s = null;
    try { s = JSON.parse(raw); } catch { /* bad row */ }
    const key = s && box.open(s.key);
    cache = key ? { key, end: String(s.end || ''), profile: s.profile || null, name: String(s.name || ''), t: Number(s.t) || 0, by: String(s.by || '') } : { lost: true };
    return cache;
  }
  async function save(c) {
    await store.setSetting(SETTING, JSON.stringify({ key: box.seal(c.key), end: c.end, profile: c.profile, name: c.name, t: c.t, by: c.by }));
    cache = c;
  }

  async function z(key, path, { method = 'GET', body, idem, wait = 20_000 } = {}) {
    const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (idem) headers['Idempotency-Key'] = idem;
    try {
      const res = await fetchFn(api + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(wait) });
      const j = await res.json().catch(() => ({}));
      return { status: res.status, ok: res.ok, j: j && typeof j === 'object' ? j : {} };
    } catch (err) {
      log(`social: zernio ${method} ${path.split('?')[0]} got no answer (${err && err.name})`);
      return { status: 0, ok: false, j: {} };
    }
  }

  const accountsOf = (c, profile) => z(c.key, `/accounts?profileId=${encodeURIComponent(profile)}&category=social`);

  async function status() {
    let c;
    try { c = await conn(); } catch (err) {
      log(`social: couldn't read the settings: ${err && err.message}`);
      return fail("Couldn't read the Zernio connection. Try again.");
    }
    if (!c || c.lost) return { ok: true, connected: false, lost: !!(c && c.lost) };
    const base = { ok: true, connected: true, keyEnd: c.end, since: c.t, by: c.by };
    const pr = await z(c.key, '/profiles');
    if (pr.status === 401) return { ...base, bad: true, error: zMessage(pr) };
    if (!pr.ok) return { ...base, error: zMessage(pr, 'Loading Zernio') };
    const list = (Array.isArray(pr.j.profiles) ? pr.j.profiles : []).filter((p) => p && OID.test(String(p._id)));
    const profiles = list.map((p) => ({ id: String(p._id), name: String(p.name || 'Profile'), accounts: Number(p.accountCount) || 0 }));
    const p = pickProfile(list, c.profile);
    if (!p) return { ...base, profiles, profile: null, accounts: [], posts: [] };
    if (p._id !== c.profile) await save({ ...c, profile: String(p._id), name: String(p.name || '') });
    const profile = { id: String(p._id), name: String(p.name || 'Profile') };
    const [ac, po] = await Promise.all([
      accountsOf(c, profile.id),
      z(c.key, `/posts?profileId=${profile.id}&limit=8&view=summary&sortBy=created-desc`),
    ]);
    if (!ac.ok) return { ...base, profiles, profile, accounts: [], posts: [], error: zMessage(ac, 'Loading the accounts') };
    return {
      ...base, profiles, profile,
      accounts: (Array.isArray(ac.j.accounts) ? ac.j.accounts : []).map(acctView).filter((a) => OID.test(a.id)),
      posts: po.ok && Array.isArray(po.j.posts) ? po.j.posts.map(postView) : [],
      postsError: po.ok ? '' : zMessage(po, 'Loading the posts'),
    };
  }

  async function connect(admin, key) {
    key = String(key ?? '').trim();
    if (!/^[\x21-\x7e]{12,300}$/.test(key)) return fail("That doesn't look like a Zernio API key. Copy it again from zernio.com → API keys.");
    const pr = await z(key, '/profiles');
    if (pr.status === 401) return fail("Zernio didn't accept that key. Copy it again from zernio.com → API keys.");
    if (pr.status === 403) return fail("That key isn't allowed to see your profiles. Make a key that can post (Publishing and Accounts on).");
    if (!pr.ok) return fail(zMessage(pr, 'Checking the key'));
    const p = pickProfile((Array.isArray(pr.j.profiles) ? pr.j.profiles : []).filter((x) => x && OID.test(String(x._id))), null);
    await save({ key, end: key.slice(-4), profile: p ? String(p._id) : null, name: p ? String(p.name || '') : '', t: now(), by: String(admin.name || '') });
    log(`social: ${admin.name} connected Zernio${p ? ` (profile ${p.name})` : ''}`);
    return status();
  }

  async function forget(admin) {
    await store.delSetting(SETTING);
    cache = null;
    log(`social: ${admin.name} disconnected Zernio`);
    return { ok: true, connected: false };
  }

  async function pick(admin, id) {
    const c = await conn();
    if (!c || c.lost) return fail('Connect Zernio first');
    if (!OID.test(String(id))) return fail('Pick a profile');
    const pr = await z(c.key, '/profiles');
    if (!pr.ok) return fail(zMessage(pr, 'Loading Zernio'));
    const p = (Array.isArray(pr.j.profiles) ? pr.j.profiles : []).find((x) => x && x._id === id);
    if (!p) return fail('That profile is gone. Tap Refresh.');
    await save({ ...c, profile: String(p._id), name: String(p.name || '') });
    log(`social: ${admin.name} now posts as Zernio profile ${p.name}`);
    return status();
  }

  async function presign(b) {
    const c = await conn();
    if (!c || c.lost) return fail('Connect Zernio first');
    const type = String(b.type || '').toLowerCase();
    const kind = UPLOAD_TYPES[type];
    if (!kind) return fail('Use a photo (JPG or PNG) or a video (MP4 or MOV)');
    const size = Number(b.size);
    if (!(size > 0)) return fail('That file is empty');
    if (size > MAX_UPLOAD) return fail('That file is over 1 GB. Trim it first.');
    const base = String(b.name || '').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'griddown';
    const r = await z(c.key, '/media/presign', { method: 'POST', body: { filename: `${base}.${EXT[type]}`, contentType: type, size: Math.round(size) } });
    if (!r.ok) return fail(zMessage(r, 'Getting an upload link'));
    const uploadUrl = httpsUrl(r.j.uploadUrl);
    const publicUrl = httpsUrl(r.j.publicUrl, 1000);
    if (!uploadUrl || !publicUrl) return fail('Zernio sent back a bad upload link. Try again.');
    return { ok: true, uploadUrl, publicUrl, kind };
  }

  async function post(admin, b) {
    const c = await conn();
    if (!c || c.lost) return fail('Connect Zernio first');
    if (!c.profile) return fail('Pick a Zernio profile first');
    const text = cleanText(b.text);
    if (text.length > MAX_TEXT) return fail(`Keep it under ${MAX_TEXT} characters (Instagram's limit)`);
    const ids = [...new Set(Array.isArray(b.accounts) ? b.accounts.map(String) : [])];
    if (!ids.length) return fail('Pick at least one account to post to');
    if (ids.length > 10 || !ids.every((id) => OID.test(id))) return fail('Bad request');
    const media = Array.isArray(b.media) ? b.media : [];
    if (media.length > 1) return fail('One photo or video per post for now');
    const items = [];
    for (const m of media) {
      const kind = m && (m.kind === 'image' || m.kind === 'video') ? m.kind : null;
      let host = '';
      try { const u = new URL(String(m && m.url)); if (u.protocol === 'https:') host = u.hostname; } catch { /* not a URL */ }
      if (!kind || !(host === 'zernio.com' || host.endsWith('.zernio.com'))) return fail('Add the photo or video again');
      items.push({ type: kind, url: String(m.url) });
    }
    if (!text && !items.length) return fail('Write something or add a photo or video');
    let when = null;
    if (b.at != null && b.at !== '') {
      const t = Date.parse(String(b.at));
      if (!Number.isFinite(t)) return fail('Pick a day and time to post');
      // Zernio posts a time that has already passed straight away, so the time has to be ahead.
      if (t < now() + 2 * 60_000) return fail('Pick a time at least a few minutes from now');
      if (t > now() + 180 * 86_400_000) return fail('Pick a time in the next 6 months');
      when = new Date(t).toISOString();
    }
    const tz = validTz(b.tz) ? b.tz : 'America/New_York';
    // Only this profile's own accounts, and each one has to be able to take this post.
    const ac = await accountsOf(c, c.profile);
    if (!ac.ok) return fail(zMessage(ac, 'Loading the accounts'));
    const mine = new Map((Array.isArray(ac.j.accounts) ? ac.j.accounts : []).map((a) => [String(a._id), a]));
    const targets = [];
    for (const id of ids) {
      const a = mine.get(id);
      if (!a) return fail("One of those accounts isn't on this profile anymore. Tap Refresh.");
      const name = platformName(a.platform);
      if (a.isActive === false || a.needsReconnection) return fail(`${name} needs reconnecting in Zernio first`);
      if (!items.length && NEEDS_MEDIA.has(a.platform)) return fail(`${name} needs a photo or video`);
      targets.push({ platform: String(a.platform), accountId: id });
    }
    // The page sends the same key for the same post, so a double tap or a retry after a lost
    // answer can't post twice (Zernio returns the first one).
    const idem = /^[A-Za-z0-9_-]{8,80}$/.test(String(b.idem || '')) ? String(b.idem) : crypto.randomUUID();
    const body = {
      platforms: targets,
      ...(text ? { content: text } : {}),
      ...(items.length ? { mediaItems: items } : {}),
      ...(when ? { scheduledFor: when, timezone: tz } : { publishNow: true }),
    };
    const r = await z(c.key, '/posts', { method: 'POST', body, idem, wait: 150_000 });
    const where = targets.map((t) => platformName(t.platform)).join(', ');
    if (r.status === 0) {
      log(`social: ${admin.name} posted to ${where}, no answer from Zernio`);
      return fail("Couldn't hear back from Zernio. Tap Refresh and check the latest posts. Posting the same thing again won't post it twice.");
    }
    if (!r.ok) {
      log(`social: ${admin.name} post to ${where} refused (${r.status} ${r.j.code || ''})`);
      return fail(zMessage(r, 'Posting'));
    }
    const p = r.j.post && typeof r.j.post === 'object' ? postView(r.j.post) : null;
    const failed = (Array.isArray(r.j.platformResults) ? r.j.platformResults : [])
      .filter((x) => x && (x.status === 'failed' || (x.error && x.status !== 'published')))
      .map((x) => ({ platform: platformName(x.platform), error: String(x.error || 'failed').slice(0, 200) }));
    if (p) for (const x of p.platforms) if (x.status === 'failed' && !failed.some((f) => f.platform === platformName(x.platform))) failed.push({ platform: platformName(x.platform), error: x.error || 'failed' });
    const outcome = when ? 'scheduled' : r.status === 200 ? 'again' : p && p.status === 'failed' ? 'failed' : failed.length ? 'partial' : 'posted';
    log(`social: ${admin.name} ${when ? `scheduled a post for ${when} on` : 'posted to'} ${where} (${outcome})`);
    return { ok: true, outcome, at: when, post: p, failed, warnings: (Array.isArray(r.j.warnings) ? r.j.warnings : []).slice(0, 3).map((w) => String(w).slice(0, 200)) };
  }

  async function cancel(admin, id) {
    const c = await conn();
    if (!c || c.lost) return fail('Connect Zernio first');
    if (!OID.test(String(id))) return fail('Bad request');
    const r = await z(c.key, `/posts/${id}`, { method: 'DELETE' });
    if (r.status === 400 && r.j.code === 'invalid_resource_state') return fail('That one already went out. Delete it in the app it went to.');
    if (!r.ok) return fail(zMessage(r, 'Canceling'));
    log(`social: ${admin.name} canceled a post`);
    return status();
  }

  async function act(admin, b) {
    if (!b || typeof b.do !== 'string') return fail('Bad request');
    try {
      switch (b.do) {
        case 'connect': return await connect(admin, b.key);
        case 'forget': return await forget(admin);
        case 'pick': return await pick(admin, b.profile);
        case 'presign': return await presign(b);
        case 'post': return await post(admin, b);
        case 'cancel': return await cancel(admin, b.id);
        default: return fail('Unknown action');
      }
    } catch (err) {
      log(`social: ${b.do} failed: ${err && err.message}`);
      return fail("That didn't work. Try again.");
    }
  }

  return { status, act };
}
