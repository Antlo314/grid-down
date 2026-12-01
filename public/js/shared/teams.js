// Teams mode: crews play in two teams, partners sitting across from each other
// (seats 0,2,4 against 1,3,5). A team's points are its crews' points added up, and the
// first team to reach the goal wins. Partners can hand each other cards on their turn
// (GIFT), and the Raiders never take from your own partner.
// The engine calls these hooks when s.mode === 'teams'.

export const MODE = 'teams';
export const SIZES = [4, 6];
export const TEAMS = [
  { id: 'sun', name: 'Team Sun', hex: '#ffb020' },
  { id: 'tide', name: 'Team Tide', hex: '#22d3ee' },
];
// Goal for the team: about one and a half crews' worth of points.
export const goalFor = (n, winPoints = 10) => Math.round(winPoints * (n >= 6 ? 2 : 1.5));
export const GIFT_MAX = 3; // cards a crew may hand over per turn

export const teamOf = (s, i) => (s.teams ? s.teams.of[i] : null);
export const partners = (s, i, j) => !!(i !== j && s.teams && s.teams.of[i] === s.teams.of[j]);
export const membersOf = (s, t) => s.players.map((_, i) => i).filter((i) => s.teams.of[i] === t);

export function init(s, api) {
  const n = s.players.length;
  if (!SIZES.includes(n)) api.no('Teams needs 4 or 6 crews');
  s.teams = { of: s.players.map((_, i) => i % 2), goal: goalFor(n, s.winPoints), gifts: 0, won: null };
  s.winPoints = s.teams.goal;
}

export function teamPoints(s, t, pointsOf, hidden = true) {
  return membersOf(s, t).reduce((a, i) => a + pointsOf(s, i, hidden), 0);
}

// The engine's win check for Teams: the crew whose turn it is wins it for their team.
export function checkWin(s, ev, pointsOf, log) {
  if (s.status !== 'playing' || s.phase === 'setup') return;
  const i = s.turn;
  const t = s.teams.of[i];
  if (teamPoints(s, t, pointsOf) >= s.teams.goal) {
    s.status = 'over';
    s.winner = i;
    s.teams.won = t;
    s.trade = null;
    log(`${TEAMS[t].name} got the grid back on and runs the city!`);
    ev.push({ t: 'win', p: i, team: t });
  }
}

export function view(s, v, me, pointsOf) {
  const open = s.status !== 'playing';
  v.teams.points = [0, 1].map((t) => membersOf(s, t).reduce((a, i) => a + pointsOf(s, i, open || i === me || (me >= 0 && s.teams.of[i] === s.teams.of[me])), 0));
  v.teams.mine = me >= 0 ? s.teams.of[me] : null;
}
