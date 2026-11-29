// Your profile: a name + 4-digit PIN (or Continue with Google) kept on the game server (server/profiles.js).
// This browser keeps the sign-in token in localStorage ('gd.account').

const KEY = 'gd.account';

function apiBase() {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]localserver(&|=|$)/.test(location.search);
  const base = local ? '' : String(window.GD_SERVER || '').trim().replace(/\/+$/, '');
  return `${base}/api/p/`;
}

export function account() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || 'null');
    return a && typeof a.token === 'string' && a.name ? a : null;
  } catch { return null; }
}

function keep(a) {
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch { /* private mode */ }
}

async function call(path, { body, auth = false } = {}) {
  const headers = {};
  const a = account();
  if (auth && a) headers.Authorization = `Bearer ${a.token}`;
  if (body) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(apiBase() + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    const r = await res.json().catch(() => null);
    if (!r) return { ok: false, error: "Couldn't reach the game server" };
    if (r.signedOut) keep(null);
    return r;
  } catch {
    return { ok: false, error: "Couldn't reach the game server" };
  }
}

function signedIn(r) {
  if (r.ok) keep({ id: r.profile.id, name: r.profile.name, token: r.token, rating: r.profile.rating, rank: r.profile.rank, admin: !!r.admin, supporter: !!r.profile.supporter });
  return r;
}

export const signup = async (name, pin, extra = {}) => signedIn(await call('signup', { body: { name, pin, ...extra } }));
export const signin = async (name, pin) => signedIn(await call('signin', { body: { name, pin } }));
// credential = the ID token from Google's button. Signed in already: adds Google to this profile.
// New Google account: { needName, suggest } until it's sent again with a crew name.
export const googleSignIn = async (credential, extra = {}) => signedIn(await call('google', { body: { credential, ...extra }, auth: true }));

export async function signout() {
  if (account()) await call('signout', { body: {}, auth: true });
  keep(null);
}

// Your own profile, fresh from the server (also refreshes the rating kept here).
export async function me() {
  if (!account()) return { ok: false, error: 'Signed out' };
  const r = await call('me', { auth: true });
  const a = account();
  if (r.ok && a) keep({ ...a, name: r.profile.name, rating: r.profile.rating, rank: r.profile.rank, admin: !!r.admin, supporter: !!r.profile.supporter });
  return r;
}

// Signed in with an admin Google account (ADMIN_EMAILS on the server). This only shows the
// admin screen; the server checks again on every admin call.
export const isAdmin = () => !!(account() && account().admin);
// Marked as a supporter by the admin (they gave on the Support page): a badge and the app early.
export const isSupporter = () => !!(account() && account().supporter);
export function noteSupporter(on) {
  const a = account();
  if (a) keep({ ...a, supporter: !!on });
}
export const adminStats = () => call('admin/stats', { auth: true });
export const adminExport = () => call('admin/export', { auth: true });
export const adminLive = () => call('admin/live', { auth: true });
export const adminPlayers = (q = '') => call(`admin/players?q=${encodeURIComponent(q)}`, { auth: true });
// action: kick | mute | unmute | ban | unban | supporter | unsupporter | close.
// id = profile id, conn = a connection, code = a room.
export const adminAct = (action, target = {}) => call('admin/act', { body: { action, ...target }, auth: true });
// Admin → Social (Zernio): connected?, the accounts and the latest posts. Then what = connect |
// forget | pick | presign | post | cancel (server/social.js).
export const adminSocial = () => call('admin/social', { auth: true });
export const adminSocialDo = (what, extra = {}) => call('admin/social', { body: { do: what, ...extra }, auth: true });

export const leaders = () => call('leaders?n=50');
// Whether this game server keeps profiles (it doesn't until it has a database).
export const profilesOn = async () => !!(await profileStatus()).ok;
// { ok, kind, google: client ID or null }
let statusP = null;
export const profileStatus = () => (statusP ||= call('status'));
export const player = (name) => call(`player?name=${encodeURIComponent(name)}`);
export const pushBadges = (badges) => (account() ? call('badges', { body: { badges }, auth: true }) : Promise.resolve({ ok: false }));
// A minute played (main.js sends it once a minute while the game is open and in use).
export const pingPlay = () => (account() ? call('ping', { body: {}, auth: true }) : Promise.resolve({ ok: false }));

// After an online game: the server's new numbers.
export function noteRecord(r) {
  const a = account();
  if (a && r && typeof r.rating === 'number') keep({ ...a, rating: r.rating });
}
