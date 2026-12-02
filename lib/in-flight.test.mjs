import test from 'node:test';
import assert from 'node:assert/strict';
import { inFlight } from './in-flight.js';

test('concurrent requests for the same key share work and retry after completion', async () => {
  const calls = [];
  const run = inFlight(new Map());
  const load = () => new Promise((resolve) => calls.push(resolve));
  const first = run('a', load), second = run('a', load);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  calls.shift()('value');
  assert.deepEqual(await Promise.all([first, second]), ['value', 'value']);
  const next = run('a', load);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  calls.shift()('next');
  assert.equal(await next, 'next');
});

test('failed work is removed so the next request can retry', async () => {
  const run = inFlight(new Map());
  await assert.rejects(run('a', async () => { throw new Error('offline'); }), /offline/);
  assert.equal(await run('a', async () => 'ok'), 'ok');
});
