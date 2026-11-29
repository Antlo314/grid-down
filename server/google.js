// "Continue with Google": checks the ID token that Google's sign-in button hands the page.
// The page sends it to us; we check Google's signature (their public keys, cached), that it
// was made for our client ID (GOOGLE_CLIENT_ID), and that it hasn't run out. No client
// secret is needed for this. We keep the Google account number (sub) and the email
// (only when Google says it's verified), so Ant can reach players who said yes to news.

import crypto from 'node:crypto';

const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const b64 = (s) => Buffer.from(String(s), 'base64url');

export function createGoogleVerifier({ clientId, fetchKeys = defaultFetchKeys, now = () => Date.now() } = {}) {
  let keys = null; // { byKid: Map, until }

  async function keyFor(kid) {
    if (!keys || keys.until < now() || !keys.byKid.has(kid)) {
      const { list, maxAge } = await fetchKeys();
      keys = { byKid: new Map(list.map((k) => [k.kid, k])), until: now() + Math.max(60, maxAge || 3600) * 1000 };
    }
    return keys.byKid.get(kid) || null;
  }

  // Returns { sub, name, email } or throws with a short reason.
  async function verify(credential) {
    if (!clientId) throw new Error('google sign-in is off');
    const parts = typeof credential === 'string' && credential.length < 4096 ? credential.split('.') : [];
    if (parts.length !== 3) throw new Error('not a token');
    let head, claims;
    try { head = JSON.parse(b64(parts[0])); claims = JSON.parse(b64(parts[1])); } catch { throw new Error('not a token'); }
    if (head.alg !== 'RS256' || !head.kid) throw new Error('wrong kind of token');
    const jwk = await keyFor(head.kid);
    if (!jwk) throw new Error('unknown key');
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), b64(parts[2]));
    if (!ok) throw new Error('bad signature');
    if (claims.aud !== clientId) throw new Error('token is for another app');
    if (!ISSUERS.has(claims.iss)) throw new Error('token is not from Google');
    if (!(Number(claims.exp) * 1000 > now())) throw new Error('token ran out');
    if (!claims.sub) throw new Error('no account');
    const email = claims.email_verified === true || claims.email_verified === 'true' ? String(claims.email || '').slice(0, 254) : '';
    return { sub: String(claims.sub), name: String(claims.given_name || claims.name || ''), email };
  }

  return { on: !!clientId, clientId: clientId || null, verify };
}

async function defaultFetchKeys() {
  const res = await fetch(CERTS);
  if (!res.ok) throw new Error(`google keys: ${res.status}`);
  const maxAge = Number((/max-age=(\d+)/.exec(res.headers.get('cache-control') || '') || [])[1]) || 3600;
  const body = await res.json();
  return { list: body.keys || [], maxAge };
}
