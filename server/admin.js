// The admin screen's API: /api/p/admin/<what>. Only a signed-in profile whose verified Google
// email is in ADMIN_EMAILS gets past the first line (profiles.adminFor).
//   GET  stats             players, emails, sign-ups, playtime and games: today, this week, per day
//   GET  export            every player with email and playtime (the spreadsheet, the news list)
//   GET  live              everyone on right now: the lobby and every room
//   GET  players?q=        every profile (newest seen first), with emails, flags and who's online
//   POST act { action, id | conn | code }   kick, mute, unmute, ban, unban, supporter, unsupporter, close (a room)
//   GET  social            Zernio: connected?, the profile, its social accounts, the latest posts
//   POST social { do, … }  connect, forget, pick, presign, post, cancel (server/social.js)

export function createAdminApi({ profiles, hub, social = null, log = (...a) => console.log(...a) }) {
  return async function adminApi(what, { post = false, body = null, query = new URLSearchParams(), token = null } = {}) {
    const admin = profiles && await profiles.adminFor(token);
    if (!admin) return { ok: false, error: 'Admins only' };
    if (!post && what === 'stats') return { ...(await profiles.adminStats()), online: hub.stats() };
    if (!post && what === 'export') return profiles.adminExport();
    if (!post && what === 'live') return { ...hub.admin.live(), stats: hub.stats() };
    if (what === 'social') {
      if (!social) return { ok: false, error: 'Social posting is off on this server' };
      return post ? social.act(admin, body) : social.status();
    }
    if (!post && what === 'players') {
      const r = await profiles.adminList(query.get('q') || '', 100);
      const on = new Set([...hub.conns.values()].map((c) => c.profile).filter(Boolean));
      if (r.ok) r.players = r.players.map((p) => ({ ...p, online: on.has(p.id) }));
      return r;
    }
    if (post && what === 'act') {
      if (!body || typeof body.action !== 'string') return { ok: false, error: 'Bad request' };
      const id = typeof body.id === 'string' ? body.id : null;
      const conn = typeof body.conn === 'string' ? body.conn : null;
      switch (body.action) {
        case 'kick': {
          if (id && id === admin.id) return { ok: false, error: "That's you" };
          if (!id && !conn) return { ok: false, error: 'Kick who?' };
          const r = hub.admin.kick({ profile: id, conn });
          log(`admin: ${admin.name} kicked ${id || conn} (${r.kicked} connection${r.kicked === 1 ? '' : 's'})`);
          return r;
        }
        case 'mute': case 'unmute': case 'ban': case 'unban': case 'supporter': case 'unsupporter': {
          const a = body.action;
          const flags = a.endsWith('mute') ? { muted: a === 'mute' } : a.endsWith('ban') ? { banned: a === 'ban' } : { supporter: a === 'supporter' };
          const r = await profiles.adminSet(admin, id, flags);
          if (r.ok) hub.admin.setMod(r.id, flags);
          return r;
        }
        case 'close': {
          const r = hub.admin.closeRoom(body.code);
          if (r.ok) log(`admin: ${admin.name} closed room ${body.code}`);
          return r;
        }
        default: return { ok: false, error: 'Unknown action' };
      }
    }
    return { ok: false, error: 'Not found' };
  };
}
