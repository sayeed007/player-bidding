// Skip overlapping polls, but run a fresh request after an explicit refresh.
export function pollGate(run) {
  let active = null, queued = null;
  return function request(force = false) {
    if (active) {
      if (!force) return active;
      queued ??= active.catch(() => {}).then(() => { queued = null; return request(); });
      return queued;
    }
    active = Promise.resolve().then(run).finally(() => { active = null; });
    return active;
  };
}
