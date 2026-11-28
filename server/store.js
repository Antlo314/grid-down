// Where analytics events are kept so they survive Cloud Run scaling to zero.
// A Postgres table on Neon, reached over HTTPS (no sockets to keep alive). With no
// DATABASE_URL the server keeps events in memory only and the dashboard says so.

export async function createStore(url, { log = console.log } = {}) {
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(url);
  await sql.query(`create table if not exists gd_events (
    id bigserial primary key, ts bigint not null, kind text not null,
    vid text, room text, props jsonb not null default '{}'::jsonb)`);
  await sql.query('create index if not exists gd_events_ts on gd_events (ts)');
  return {
    kind: 'neon',
    // The newest `limit` events from before `before` (the server's boot time), oldest first.
    async load(before, limit = 200000) {
      const rows = await sql.query('select ts, kind, vid, room, props from gd_events where ts < $1 order by ts desc limit $2', [before, limit]);
      return rows.reverse().map((r) => ({ t: Number(r.ts), k: r.kind, v: r.vid || null, r: r.room || null, p: r.props || {} }));
    },
    async append(events) {
      if (!events.length) return;
      const ts = [], kind = [], vid = [], room = [], props = [];
      for (const e of events) { ts.push(e.t); kind.push(e.k); vid.push(e.v || null); room.push(e.r || null); props.push(JSON.stringify(e.p || {})); }
      await sql.query(
        'insert into gd_events (ts, kind, vid, room, props) select * from unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::jsonb[])',
        [ts, kind, vid, room, props],
      );
      log(`analytics: saved ${events.length} event(s)`);
    },
  };
}
