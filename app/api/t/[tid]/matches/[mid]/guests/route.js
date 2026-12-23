import { api, body, col, fail, need, audit, oid } from '@/lib/server';
import { getMatch, squad } from '@/lib/matchapi';
import { eventHas, swapInLineup } from '@/lib/roster';

const same = (a, b) => String(a) === String(b);
const editable = (m) => {
  if (m.resultState === 'final') fail(409, 'Result is final - substitutes can no longer change');
  if (['cancelled', 'postponed'].includes(m.status)) fail(400, `match is ${m.status}`);
};
/** Write only if nobody changed the guests or events since we read them. */
async function save(m, set) {
  const r = await (await col('matches')).updateOne({ _id: m._id, resultState: { $ne: 'final' }, guests: m.guests ?? { $exists: false }, events: m.events ?? { $exists: false } }, { $set: set });
  if (!r.matchedCount) fail(409, 'the match changed meanwhile, try again');
}

/** Lend a player to `teamId` for THIS match only: {teamId, playerId, forPlayerId?}. forPlayerId = the absent player he covers. */
export const POST = api(async (req, { params }) => {
  const { tid, mid } = params;
  const u = await need(['organizer', 'auctioneer'], tid);
  const b = await body(req);
  const m = await getMatch(tid, mid);
  editable(m);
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
  }
  const g = { playerId: p._id, teamId, fromTeamId: p.teamId || null, forPlayerId: out?._id || null };
  await save(m, { guests: [...(m.guests || []), g], ...(out ? swapInLineup(m, side, out._id, p._id) : {}) });
  await audit(tid, u, 'match.guest.add', { matchId: mid, ...g, name: p.name, forName: out?.name });
  return { ok: true };
});

/** Undo: {playerId}. The covered player gets his lineup place back. */
export const DELETE = api(async (req, { params }) => {
  const { tid, mid } = params;
  const u = await need(['organizer', 'auctioneer'], tid);
  const { playerId } = await body(req);
  const m = await getMatch(tid, mid);
  editable(m);
  const g = (m.guests || []).find((x) => same(x.playerId, playerId)) || fail(404, 'substitute not found');
  if (eventHas(m, playerId)) fail(409, 'this player has events in the match; remove those first');
  const side = same(m.homeTeamId, g.teamId) ? 'home' : 'away';
  await save(m, { guests: m.guests.filter((x) => x !== g), ...swapInLineup(m, side, g.playerId, g.forPlayerId) });
  await audit(tid, u, 'match.guest.remove', { matchId: mid, ...g });
  return { ok: true };
});
