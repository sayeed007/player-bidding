'use client';
import clsx from 'clsx';
import { CalendarClock, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui';
import { dayLabel, isDone } from '@/lib/fixtures-view';

/** One matchday: striped by `index` while still to play, one muted look when everything is played, highlighted when it is the next one to play. */
export function Matchday({ day, title, matches, index, next, right, children }) {
  const n = matches.find((m) => m.matchday)?.matchday, done = matches.every(isDone);
  return (
    <section aria-current={next ? 'date' : undefined}
      className={clsx('rounded-2xl border p-3 sm:p-4', next ? 'glow-primary border-primary bg-primary/10' : done ? 'border-line/60 bg-surface/40' : index % 2 ? 'border-violet/40 bg-violet/20' : 'border-line bg-bg/60')}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden className={clsx('h-9 w-1.5 rounded-full', next ? 'grad-volt' : done ? 'bg-muted/50' : 'bg-cyan')} />
        <div className="min-w-[190px] flex-1">
          <h3 className={clsx('m-0 font-display text-lg font-bold uppercase leading-tight tracking-wider', next ? 'text-primary' : done ? 'text-muted' : 'text-fg')}>{title || (n ? `Matchday ${n}` : dayLabel(day))}</h3>
          <p className="m-0 text-xs text-muted">{!title && n ? `${dayLabel(day)} · ` : ''}{matches.length} {matches.length === 1 ? 'match' : 'matches'}</p>
        </div>
        {next && <span className="grad-volt inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"><CalendarClock size={14} aria-hidden />Next matchday</span>}
        {done && <Badge color="green"><CheckCircle2 size={13} aria-hidden className="mr-1" />Completed</Badge>}
        {right}
      </div>
      {children}
    </section>
  );
}
