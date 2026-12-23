// Who plays for whom in ONE match (pure, no DB). A player's `teamId` is only his team today: he may be a guest of another
// team for a match, or may have been replaced since. Everything here keeps the match on the team he actually played for.
import { isPlayedMatch } from './fixtures.js';

const S = String;
const EVENT_IDS = ['playerId', 'assistPlayerId', 'inPlayerId'];
export const eventHas = (m, pid) => (m.events || []).some((e) => EVENT_IDS.some((k) => e[k] && S(e[k]) === S(pid)));

/** Map playerId -> teamId for everyone this match itself ties to a team. An unplayed lineup is only a plan, so it does not count. */
export function matchTeams(m) {
  const out = new Map(), here = [m.homeTeamId, m.awayTeamId].filter(Boolean).map(S);
  if (isPlayedMatch(m)) {
    for (const side of ['home', 'away']) for (const id of m.lineups?.[side] || []) out.set(S(id), m[`${side}TeamId`]);
    for (const e of m.events || []) for (const k of EVENT_IDS) if (e[k]) out.set(S(e[k]), e.teamId);
  }
  for (const g of m.guests || []) if (here.includes(S(g.teamId))) out.set(S(g.playerId), g.teamId);
  return out;
}

/** Team id a player was available for in a FINAL match (null = none), looking past a later replacement and a covering guest. */
export function teamInMatch(p, m) {
  const on = matchTeams(m).get(S(p._id));
  if (on) return on;
  if ((m.guests || []).some((g) => g.forPlayerId && S(g.forPlayerId) === S(p._id))) return null;
  // ponytail: "before the replacement" = finalized before it, and only the latest move is remembered; keep a membership history if players move twice
  const before = (at) => !!at && !!m.finalizedAt && new Date(m.finalizedAt) < new Date(at);
  if (p.releasedFrom && before(p.releasedAt)) return p.releasedFrom;
  return p.teamId && !before(p.joinedAt) ? p.teamId : null;
}

/** Players selectable in a match: Map id -> player with `teamId` = the side he plays for here. Someone covered by a guest is out. */
export function rosterOf(m, players) {
  const on = matchTeams(m), here = [m.homeTeamId, m.awayTeamId].filter(Boolean).map(S);
  const absent = new Set((m.guests || []).map((g) => g.forPlayerId && S(g.forPlayerId)).filter(Boolean));
  const guests = new Set((m.guests || []).map((g) => S(g.playerId)));
  const out = new Map();
  for (const p of players) {
    const id = S(p._id), teamId = on.get(id) ?? p.teamId;
    if (!teamId || !here.includes(S(teamId)) || (absent.has(id) && !eventHas(m, id))) continue;
    out.set(id, { ...p, teamId, ...(guests.has(id) ? { guest: true } : {}) });
  }
  return out;
}

/** $set that hands `outId`'s place (and pitch position) in one side's lineup to `inId`; inId null just takes him off. {} = not in it. */
export function swapInLineup(m, side, outId, inId) {
  const ids = m.lineups?.[side] || [], o = S(outId);
  if (!ids.some((id) => S(id) === o)) return {};
  const drop = !inId || ids.some((id) => S(id) === S(inId)); // already there: do not list him twice
  const set = { [`lineups.${side}`]: drop ? ids.filter((id) => S(id) !== o) : ids.map((id) => (S(id) === o ? inId : id)) };
  const meta = m.lineupMeta?.[side];
  if (meta?.positions) {
    set[`lineupMeta.${side}`] = { ...meta, positions: drop ? meta.positions.filter((p) => S(p.playerId) !== o) : meta.positions.map((p) => (S(p.playerId) === o ? { ...p, playerId: S(inId) } : p)) };
  }
  return set;
}

/** Problems with replacing `out` by `inn` at `price` after the auction. hard = never allowed; soft = the organizer may confirm. */
export function replaceProblems(team, out, inn, price) {
  const hard = [], soft = [];
  const spent = (team.spent || 0) - (out.price || 0) + price;
  if (spent > team.budget && price > (out.price || 0)) hard.push(`${team.name} can pay at most ${team.budget - (team.spent || 0) + (out.price || 0)} for the replacement`);
  if (out.category !== inn.category) soft.push(`${inn.name} is category ${inn.category || '?'}, ${out.name} is ${out.category || '?'}: the squad will no longer match the category quota`);
  return { hard, soft };
}
