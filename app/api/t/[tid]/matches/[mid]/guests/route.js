import { api, body, col, fail, need, audit, oid } from '@/lib/server';
import { getMatch, matchTitle, notifyTeams, squad } from '@/lib/matchapi';
import { eventHas, swapInLineup } from '@/lib/roster';

const same = (a, b) => String(a) === String(b);
const isFinal = (m) => m.resultState === 'final';
/** Who may change this match's guests. On a final result it is a correction: organizer only, with a reason. Returns the reason ('' before final). */
async function editable(m, tid, b) {
  if (['cancelled', 'postponed'].includes(m.status)) fail(400, `match is ${m.status}`);
  if (!isFinal(m)) return '';
  await need(['organizer'], tid);
  const reason = String(b.reason || '').trim().slice(0, 300);
  if (reason.length < 3) fail(400, 'a reason is required for corrections');
  return reason;
}
/** Write only if nobody changed the match since we read it. A final match also gets a history entry and tells both teams. */
async function save(tid, m, u, set, reason, text) {
  const before = { guests: m.guests || [], lineups: m.lineups };
  const r = await (await col('matches')).updateOne({ _id: m._id, resultState: m.resultState, guests: m.guests ?? { $exists: false }, events: m.events ?? { $exists: false } },
    { $set: set, ...(isFinal(m) ? { $push: { history: { at: new Date(), by: u.username, reason, before } } } : {}) });
  if (!r.matchedCount) fail(409, 'the match changed meanwhile, try again');
  if (isFinal(m)) await notifyTeams(tid, m, 'result', 'Result corrected', `${await matchTitle(tid, m)}: ${text} (${reason})`);
}

/** Lend a player to `teamId` for THIS match only: {teamId, playerId, forPlayerId?, reason? (final match)}. forPlayerId = the absent player he covers. */
export const POST = api(async (req, { params }) => {
  const { tid, mid } = params;
  const u = await need(['organizer', 'auctioneer'], tid);
  const b = await body(req);
  const m = await getMatch(tid, mid);
  const reason = await editable(m, tid, b);
  const teamId = oid(b.teamId);
  const side = same(m.homeTeamId, teamId) ? 'home' : same(m.awayTeamId, teamId) ? 'away' : fail(400, 'that team is not in this match');
  const p = await (await col('players')).findOne({ _id: oid(b.playerId), tournamentId: oid(tid) }) || fail(404, 'player not found');
  const sq = await squad(tid, m);
  if (sq.has(String(p._id)) || [m.homeTeamId, m.awayTeamId].some((t) => t && same(t, p.teamId))) fail(409, `${p.name} already belongs to a team in this match`);
  if (!['sold', 'approved', 'unsold'].includes(p.status)) fail(409, `${p.name} is ${p.status} and cannot play`);
  let out = null;
  if (b.forPlayerId) {
    out = sq.get(String(oid(b.forPlayerId)));
    if (!out || out.guest || !same(out.teamId, teamId)) fail(400, 'the absent player must be from the same team');
    if (eventHas(m, out._id)) fail(409, `${out.name} already has events in this match`);
    if (same(m.potmPlayerId, out._id)) fail(409, `${out.name} is the player of this match, so he played`);
  }
  const g = { playerId: p._id, teamId, fromTeamId: p.teamId || null, forPlayerId: out?._id || null };
  await save(tid, m, u, { guests: [...(m.guests || []), g], ...(out ? swapInLineup(m, side, out._id, p._id) : {}) }, reason, `${p.name} added as a substitute`);
  await audit(tid, u, 'match.guest.add', { matchId: mid, ...g, name: p.name, forName: out?.name, reason });
  return { ok: true };
});

/** Undo: {playerId, reason? (final match)}. The covered player gets his lineup place back. */
export const DELETE = api(async (req, { params }) => {
  const { tid, mid } = params;
  const u = await need(['organizer', 'auctioneer'], tid);
  const b = await body(req), { playerId } = b;
  const m = await getMatch(tid, mid);
  const reason = await editable(m, tid, b);
  const g = (m.guests || []).find((x) => same(x.playerId, playerId)) || fail(404, 'substitute not found');
  if (eventHas(m, playerId)) fail(409, 'this player has events in the match; remove those first');
  if (same(m.potmPlayerId, playerId)) fail(409, 'he is the player of the match; change that first');
  const side = same(m.homeTeamId, g.teamId) ? 'home' : 'away';
  await save(tid, m, u, { guests: m.guests.filter((x) => x !== g), ...swapInLineup(m, side, g.playerId, g.forPlayerId) }, reason, 'a substitute was removed');
  await audit(tid, u, 'match.guest.remove', { matchId: mid, ...g, reason });
  return { ok: true };
});
