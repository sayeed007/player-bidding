import test from 'node:test';
import assert from 'node:assert';
import { matchTeams, replaceProblems, rosterOf, swapInLineup } from './roster.js';
import { computeStats } from './stats.js';
import { goalsBySide, scoreFromEvents } from './standings.js';

const players = [
  { _id: 'a1', name: 'A1', teamId: 'A' }, { _id: 'a2', name: 'A2', teamId: 'A' },
  { _id: 'b1', name: 'B1', teamId: 'B' }, { _id: 'c1', name: 'C1', teamId: 'C' },
  { _id: 'old', name: 'Old', teamId: null, releasedFrom: 'A' }, { _id: 'free', name: 'Free', teamId: null },
];
const base = { homeTeamId: 'A', awayTeamId: 'B', status: 'scheduled', resultState: 'open', score: { home: 0, away: 0 }, stage: 'league', events: [], lineups: { home: [], away: [] } };

test('a guest plays for the borrowing team and the player he covers is out', () => {
  const r = rosterOf({ ...base, guests: [{ playerId: 'c1', teamId: 'A', forPlayerId: 'a2' }] }, players);
  assert.deepEqual([...r.keys()], ['a1', 'b1', 'c1']);
  assert.equal(r.get('c1').teamId, 'A');
  assert.equal(r.get('c1').guest, true);
});

test('a replaced player stays on his old team in played matches only', () => {
  const lineups = { home: ['old'], away: [] };
  assert.equal(rosterOf({ ...base, lineups }, players).has('old'), false); // planned lineup, not played
  assert.equal(rosterOf({ ...base, lineups, status: 'completed' }, players).get('old').teamId, 'A');
  assert.equal(matchTeams({ ...base, guests: [{ playerId: 'c1', teamId: 'X' }] }).size, 0); // the match's team changed since
});

test('stats: guest goals are his own, a replaced player keeps his, own goals credit the opponent', () => {
  const m = {
    ...base, status: 'completed', resultState: 'final', guests: [{ playerId: 'c1', teamId: 'A' }, { playerId: 'free', teamId: 'B' }],
    events: [
      { type: 'goal', teamId: 'A', playerId: 'c1' }, { type: 'goal', teamId: 'A', playerId: 'old' },
      { type: 'own_goal', teamId: 'A', playerId: 'c1' }, { type: 'own_goal', teamId: 'B', playerId: 'b1' },
    ],
  };
  assert.deepEqual(scoreFromEvents(m), { home: 3, away: 1 });
  assert.deepEqual(goalsBySide(m).away.map((e) => e.playerId), ['c1']);
  const teams = ['A', 'B', 'C'].map((x) => ({ _id: x, name: x }));
  const g = (id) => computeStats(players, teams, [{ ...m, score: { home: 3, away: 1 } }], {}).players.find((p) => p.playerId === id);
  assert.deepEqual([g('c1').goals, g('c1').og, g('c1').P, g('c1').teamName], [1, 1, 1, 'C']);
  assert.deepEqual([g('old').goals, g('old').teamName], [1, 'A']);
  assert.deepEqual([g('free').P, g('free').teamId], [1, null]);
});

test('swapInLineup keeps the slot and position, never duplicates', () => {
  const m = { lineups: { home: ['a1', 'a2'] }, lineupMeta: { home: { size: 5, positions: [{ playerId: 'a2', x: 10, y: 20 }] } } };
  assert.deepEqual(swapInLineup(m, 'home', 'a2', 'c1'), { 'lineups.home': ['a1', 'c1'], 'lineupMeta.home': { size: 5, positions: [{ playerId: 'c1', x: 10, y: 20 }] } });
  assert.deepEqual(swapInLineup(m, 'home', 'a2', 'a1')['lineups.home'], ['a1']);
  assert.deepEqual(swapInLineup(m, 'home', 'a2', null)['lineups.home'], ['a1']);
  assert.deepEqual(swapInLineup(m, 'home', 'zz', 'c1'), {});
});

test('replacement: budget is a hard stop, another category needs confirmation', () => {
  const team = { name: 'T', budget: 100, spent: 95 }, out = { name: 'O', category: 'A', price: 30 };
  assert.deepEqual(replaceProblems(team, out, { name: 'I', category: 'A' }, 30), { hard: [], soft: [] });
  assert.equal(replaceProblems(team, out, { name: 'I', category: 'A' }, 35).hard.length, 0);
  assert.equal(replaceProblems(team, out, { name: 'I', category: 'A' }, 36).hard.length, 1);
  assert.equal(replaceProblems(team, out, { name: 'I', category: 'B' }, 30).soft.length, 1);
});

test('clean sheet without a lineup goes to the keepers the team had for that match', () => {
  const day = (n) => new Date(Date.UTC(2026, 0, n)), GK = { position: 'GK' };
  const ps = [
    { _id: 'oldGk', name: 'Old', teamId: null, releasedFrom: 'A', releasedAt: day(5), ...GK }, { _id: 'newGk', name: 'New', teamId: 'A', joinedAt: day(5), ...GK },
    { _id: 'cGk', name: 'Guest', teamId: 'C', ...GK },
  ];
  const fin = (n, x) => ({ ...base, status: 'completed', resultState: 'final', score: { home: 1, away: 0 }, finalizedAt: day(n), ...x });
  const cs = (m) => computeStats(ps, [{ _id: 'A', name: 'A' }, { _id: 'B', name: 'B' }, { _id: 'C', name: 'C' }], [m], {}).players.map((p) => p.cleanSheets);
  assert.deepEqual(cs(fin(1)), [1, 0, 0]); // before the replacement
  assert.deepEqual(cs(fin(9)), [0, 1, 0]); // after it
  assert.deepEqual(cs(fin(9, { guests: [{ playerId: 'cGk', teamId: 'A', forPlayerId: 'newGk' }] })), [0, 0, 1]);
});
