export function inFlight(pending) {
  return (key, load) => {
    if (!pending.has(key)) {
      const promise = Promise.resolve().then(load).finally(() => pending.delete(key));
      pending.set(key, promise);
    }
    return pending.get(key);
  };
}
