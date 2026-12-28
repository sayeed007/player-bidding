'use client';
import { use, useState } from 'react';
import { useApi } from '@/lib/client';
import { Button, Card, Empty, PageHeader } from '@/components/ui';
import { Matchday } from '@/components/Matchday';
import { groupMatches, nextDay } from '@/lib/fixtures-view';
import { arr, byId, Load, MatchCard, FILTER_SELECT } from '../ops';

export default function Fixtures({ params }) {
  const { tid } = use(params);
  const r = useApi(`/api/t/${tid}/matches`, { poll: 30000 });
  const teams = arr(useApi(`/api/t/${tid}/teams`).data, 'teams');
  const [team, setTeam] = useState('');
  return (
    <>
      <PageHeader title="Fixtures & results" subtitle="Published schedule and completed scores" />
      <Load r={r}>{(d) => {
        const all = arr(d, 'matches');
        // Options come from the teams list, so the filter works before any fixture exists; match names fill in anything missing.
        const names = new Map(teams.map((t) => [String(t._id), t.name]));
        for (const m of all) for (const [id, n] of [[m.homeTeamId, m.homeName], [m.awayTeamId, m.awayName]]) if (id && n && !names.has(String(id))) names.set(String(id), n);
        const list = all.filter((m) => !team || [m.homeTeamId, m.awayTeamId].map(String).includes(team));
        const next = nextDay(all);
        const tm = byId(teams);
        return (
          <>
            <Card className="!my-3 !p-3 sm:flex sm:items-center sm:gap-3">
              <label className="grid flex-1 gap-1 text-xs font-medium text-muted">Show matches for
                <select className={FILTER_SELECT} value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
                  <option value="">All teams</option>
                  {[...names].filter(([, n]) => n).sort((x, y) => x[1].localeCompare(y[1])).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                </select>
              </label>
              <div className="mt-2 flex min-h-10 items-center justify-between gap-3 text-sm sm:mt-5 sm:w-40">
                <span className="text-muted tabular-nums">{list.length} matches</span>
                {team && <Button size="sm" variant="ghost" onClick={() => setTeam('')}>Clear</Button>}
              </div>
            </Card>
            {!list.length && <div className="mt-3"><Empty>No fixtures published yet.</Empty></div>}
            <div className="mt-4 grid gap-4">
              {groupMatches(list, 'date').map(([k, ms], i) => (
                <Matchday key={k || 'none'} day={k} matches={ms} index={i} next={!!k && k === next}>
                  <div className="grid gap-3 md:grid-cols-2">{ms.map((m) => <MatchCard key={m._id} tid={tid} m={m} teams={tm} />)}</div>
                </Matchday>
              ))}
            </div>
          </>
        );
      }}</Load>
    </>
  );
}
