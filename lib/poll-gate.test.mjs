import test from 'node:test';
import assert from 'node:assert/strict';
import { pollGate } from './poll-gate.js';

test('polls do not overlap and a manual refresh waits for a fresh request', async () => {
  const pending = [];
  let active = 0, maximum = 0;
  const gate = pollGate(() => new Promise((resolve) => {
    active++;
    maximum = Math.max(maximum, active);
    pending.push(() => { active--; resolve(); });
  }));
  const first = gate();
  gate();
  await Promise.resolve();
  assert.equal(pending.length, 1);
  const refresh = gate(true);
  pending.shift()();
  await first;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending.length, 1);
  pending.shift()();
  await refresh;
  assert.equal(maximum, 1);
});

test('a failed request does not block later polling', async () => {
  let calls = 0;
  const gate = pollGate(async () => { if (++calls === 1) throw new Error('offline'); });
  await assert.rejects(gate(), /offline/);
  await gate();
  assert.equal(calls, 2);
});
