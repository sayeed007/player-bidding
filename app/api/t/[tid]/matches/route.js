import { ObjectId } from 'mongodb';
import { api, audit, body, col, fail, json, need, oid, tour } from '@/lib/server';
import { fromMin, toMin } from '@/lib/fixtures';
import { conflicts, decorate, isStaff, matchTitle, notifyTeams, teamsOf } from '@/lib/matchapi';

export const dynamic = 'force-dynamic';

export const GET = api(async (req, { params }) => {
  const { tid } = params;
  const staff = new URL(req.url).searchParams.get('all') && (await isStaff(tid));
  const ms = await (await col('matches')).find({ tournamentId: oid(tid), ...(staff ? {} : { published: true }) }).toArray();
  ms.sort((a, b) => String(a.start || '9').localeCompare(String(b.start || '9')) || (a.round || 0) - (b.round || 0));
  return { matches: await decorate(tid, ms, staff) };
});

/** Add one match by hand: {homeTeamId, awayTeamId, start, stage: 'league'|'playoff', label?, venue?, referee?, publish?, force?}. League matches count in the table. */
export const POST = api(async (req, { params }) => {
  const { tid } = params;
  const u = await need(['organizer'], tid);
  const b = await body(req), t = await tour(tid), text = (v) => String(v || '').trim().slice(0, 100);
  const teams = await teamsOf(tid, { status: 'approved' });
  const [home, away] = [b.homeTeamId, b.awayTeamId].map((x) => teams.find((y) => String(y._id) === String(x))?._id || fail(400, 'choose two approved teams'));
  if (String(home) === String(away)) fail(400, 'a team cannot play itself');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(b.start) || fromMin(toMin(b.start)) !== b.start) fail(400, 'start must be a valid date and time');
  if (!['league', 'playoff'].includes(b.stage)) fail(400, 'choose the match type');

  const mc = await col('matches'), all = await mc.find({ tournamentId: oid(tid) }).toArray();
  const m = { _id: new ObjectId(), tournamentId: oid(tid), stage: b.stage, label: b.stage === 'league' ? 'League match' : text(b.label) || 'Extra match' };
  if (b.stage === 'league' && all.some((x) => x.stage === 'group')) {
    const groupOf = (id) => all.find((x) => x.stage === 'group' && [x.homeTeamId, x.awayTeamId].some((y) => String(y) === String(id)))?.group;
    if (!groupOf(home) || groupOf(home) !== groupOf(away)) fail(400, 'both teams must be in the same group');
    Object.assign(m, { stage: 'group', group: groupOf(home), label: 'Group match' });
  }
  Object.assign(m, {
    homeTeamId: home, awayTeamId: away, start: b.start, end: fromMin(toMin(b.start) + (t.matchDuration || 60)), venue: text(b.venue) || null, referee: text(b.referee),
    status: b.publish ? 'upcoming' : 'scheduled', published: !!b.publish, score: { home: 0, away: 0 }, resultState: 'open', events: [], lineups: { home: [], away: [] }, potmPlayerId: null, history: [],
  });
  const bad = await conflicts(tid, t, [...all, m], m._id);
  if (bad.length && !b.force) return json({ error: `Conflicts: ${bad.map((v) => v.message).join('; ')}`, violations: bad }, 409);
  await mc.insertOne(m);
  await audit(tid, u, 'match.add', { matchId: String(m._id), stage: m.stage, home, away, start: m.start, venue: m.venue, published: m.published });
  if (m.published) await notifyTeams(tid, m, 'fixture', 'Match added', `${await matchTitle(tid, m)}: ${m.start.replace('T', ' ')} at ${m.venue || 'TBD'}`);
  return { ok: true, _id: m._id };
});
