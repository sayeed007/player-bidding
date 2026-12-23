import { api, body, client, col, fail, need, audit, notify, oid, tour } from '@/lib/server';
import { isPlayedMatch } from '@/lib/fixtures';
import { replaceProblems, swapInLineup } from '@/lib/roster';

const same = (a, b) => String(a) === String(b);

/**
 * After the auction: [pid] leaves his team and an unassigned player takes the place.
 * {inPlayerId, reason, price? (default: the old price), outcome: 'withdrawn'|'unsold', captain?, force? (accept another category)}
 * Money follows the same audited trail as a sale correction. Played matches keep the old player; upcoming lineups get the new one.
 */
export const POST = api(async (req, { params }) => {
  const u = await need(['organizer'], params.tid);
  const t = await tour(params.tid);
  if (!['auction_completed', 'tournament_in_progress'].includes(t.status)) fail(409, 'players are replaced after the auction is completed; during it use a sale correction');
  const b = await body(req);
  const reason = String(b.reason || '').trim().slice(0, 300);
  if (reason.length < 3) fail(400, 'a reason is required');
  const outcome = b.outcome === 'unsold' ? 'unsold' : 'withdrawn';
  const outId = oid(params.pid), inId = oid(b.inPlayerId);
  let done;
  const s = (await client()).startSession();
  try {
    await s.withTransaction(async () => {
      const o = { session: s };
      const [P, T, S, L, M] = await Promise.all(['players', 'teams', 'sales', 'ledger', 'matches'].map(col));
      const out = await P.findOne({ _id: outId, tournamentId: t._id }, o) || fail(404, 'player not found');
      const inn = await P.findOne({ _id: inId, tournamentId: t._id }, o) || fail(404, 'replacement not found');
      if (!out.teamId) fail(409, `${out.name} is not in a team`);
      if (inn.teamId || !['approved', 'unsold'].includes(inn.status)) fail(409, `${inn.name} is not available (must be approved or unsold, without a team)`);
      const team = await T.findOne({ _id: out.teamId, tournamentId: t._id }, o) || fail(404, 'team not found');
      const old = out.price || 0, price = b.price == null || b.price === '' ? old : Number(b.price);
      if (!Number.isInteger(price) || price < 0) fail(400, 'price must be a whole number, 0 or more');
      const { hard, soft } = replaceProblems(team, out, inn, price);
      if (hard.length) fail(409, hard.join('; '));
      if (soft.length && !b.force) fail(409, `${soft.join('; ')}. Confirm the category change to continue.`);

      const at = new Date(), why = `replacement (${out.name} -> ${inn.name}): ${reason}`;
      const sale = out.saleId && await S.findOne({ _id: out.saleId, status: 'confirmed' }, o);
      const { insertedId: saleId } = await S.insertOne({ tournamentId: t._id, lotNo: sale?.lotNo ?? null, playerId: inId, teamId: team._id, price, at, status: 'confirmed', replacementFor: outId }, o);
      if (sale) await S.updateOne({ _id: sale._id }, { $set: { status: 'voided', voidReason: why, voidedBy: u._id, voidedAt: at, supersededBy: saleId } }, o);
      await L.insertMany([
        { tournamentId: t._id, teamId: team._id, delta: old, reason: why, saleId: sale?._id ?? null, at },
        { tournamentId: t._id, teamId: team._id, delta: -price, reason: why, saleId, at },
      ], o);

      const inc = { spent: price - old };
      if (out.category !== inn.category) Object.assign(inc, { [`counts.${out.category}`]: -1, [`counts.${inn.category}`]: 1 });
      const set = {};
      if (out.captain) Object.assign(set, { captainName: b.captain ? inn.name : '', captainPlayerId: b.captain ? inId : null });
      await T.updateOne({ _id: team._id }, { $inc: inc, ...(out.captain ? { $set: set } : {}) }, o);
      await P.updateOne({ _id: outId }, { $set: { status: outcome, teamId: null, price: null, saleId: null, captain: false, releasedFrom: team._id, releasedAt: at } }, o);
      await P.updateOne({ _id: inId }, { $set: { status: 'sold', teamId: team._id, price, saleId, captain: !!(out.captain && b.captain), joinedAt: at } }, o);

      for (const m of await M.find({ tournamentId: t._id, resultState: { $ne: 'final' } }, o).toArray()) {
        if (isPlayedMatch(m)) continue; // under way or awaiting approval: the old player really played it
        const mset = same(m.homeTeamId, team._id) ? swapInLineup(m, 'home', outId, inId) : same(m.awayTeamId, team._id) ? swapInLineup(m, 'away', outId, inId) : {};
        const lent = outcome === 'withdrawn' && (m.guests || []).find((g) => same(g.playerId, outId)); // he can no longer help another team either
        if (lent) Object.assign(mset, { guests: m.guests.filter((g) => g !== lent) }, swapInLineup(m, same(m.homeTeamId, lent.teamId) ? 'home' : 'away', outId, lent.forPlayerId));
        if (Object.keys(mset).length) await M.updateOne({ _id: m._id }, { $set: mset }, o);
      }
      done = { out: out.name, in: inn.name, team, old, price };
    });
  } finally { await s.endSession(); }
  await audit(t._id, u, 'player.replace', { outPlayerId: outId, inPlayerId: inId, out: done.out, in: done.in, teamId: done.team._id, oldPrice: done.old, price: done.price, outcome, reason });
  await notify(t._id, { all: true }, 'info', 'Squad change', `${done.team.name}: ${done.in} replaces ${done.out}`);
  return { ok: true };
});
