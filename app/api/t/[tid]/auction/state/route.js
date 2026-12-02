import { cookies } from 'next/headers';
import { api, me } from '@/lib/server';
import { load, state } from '@/lib/auction';
import { inFlight } from '@/lib/in-flight';

export const dynamic = 'force-dynamic';

// Spectators and the projector send no session cookie and all see the same thing, so one database read per second per
// server instance is enough for any number of them. Logged-in viewers always get a fresh, personal answer.
const seen = (globalThis._stateCache ??= new Map());
// shortcut: sharing is per server instance; use shared infrastructure if instances need to coordinate.
const share = inFlight(globalThis._stateInFlight ??= new Map());
export const GET = api(async (req, { params }) => {
  const anon = !(await cookies()).get('s');
  const hit = anon && seen.get(params.tid);
  if (hit && Date.now() - hit.at < 1000) return { ...hit.v, now: Date.now() }; // fresh server clock keeps the countdown exact
  if (!anon) {
    const { t, a } = await load(params.tid);
    return state(t, a, await me());
  }
  const v = await share(params.tid, async () => {
    const { t, a } = await load(params.tid);
    const result = await state(t, a, null);
    seen.set(params.tid, { at: Date.now(), v: result });
    return result;
  });
  return { ...v, now: Date.now() };
});
