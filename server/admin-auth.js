// Admin passcode check. The passcode only ever lives in the ADMIN_PASSCODE environment
// variable on the server; the page sends what you type and gets back a signed, expiring token.
// Wrong guesses are rate limited per address and across the whole server.

import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createAdminAuth(opts = {}) {
  const passcode = String(opts.passcode || '');
  const now = opts.now || (() => Date.now());
  const ttlMs = (opts.ttlHours ?? 8) * 3600_000;
  const maxFails = opts.maxFails ?? 5;           // wrong guesses per address before a lockout
  const lockMs = opts.lockMinutes ? opts.lockMinutes * 60_000 : 15 * 60_000;
  const globalFails = opts.globalFails ?? 40;    // wrong guesses per hour, all addresses together
  const failDelayMs = opts.failDelayMs ?? 400;
  const secret = sha(`gd-admin-v1|${passcode}`);
  const byIp = new Map();                        // ip → { fails, lockUntil, last }
  let recent = [];                               // times of recent wrong guesses

  const enabled = () => passcode.length > 0;
  const sign = (exp) => crypto.createHmac('sha256', secret).update(String(exp)).digest('base64url');

  function sweep() {
    const t = now();
    recent = recent.filter((x) => t - x < 3600_000);
    for (const [ip, e] of byIp) if (t - e.last > 3600_000 && e.lockUntil < t) byIp.delete(ip);
  }

  async function login(ip, code) {
    if (!enabled()) return { status: 503, error: 'Admin is not set up on this server' };
    sweep();
    const t = now();
    const e = byIp.get(ip) || { fails: 0, lockUntil: 0, last: t };
    if (e.lockUntil > t) return { status: 429, error: 'Too many wrong tries. Try again later.', retryAfter: Math.ceil((e.lockUntil - t) / 1000) };
    if (recent.length >= globalFails) return { status: 429, error: 'Too many wrong tries. Try again later.', retryAfter: 600 };
    const ok = crypto.timingSafeEqual(sha(code), sha(passcode));
    if (ok) {
      byIp.delete(ip);
      const exp = t + ttlMs;
      return { status: 200, token: `${exp}.${sign(exp)}`, exp };
    }
    e.fails += 1; e.last = t; recent.push(t);
    if (e.fails >= maxFails) { e.lockUntil = t + lockMs; e.fails = 0; }
    byIp.set(ip, e);
    if (failDelayMs) await sleep(failDelayMs);
    return { status: 401, error: 'Wrong passcode', left: e.lockUntil > t ? 0 : maxFails - e.fails };
  }

  function verify(token) {
    if (!enabled() || typeof token !== 'string') return false;
    const [exp, sig] = token.split('.');
    if (!/^\d{10,16}$/.test(exp || '') || !sig || Number(exp) < now()) return false;
    const want = sign(exp);
    return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }

  return { enabled, login, verify };
}
