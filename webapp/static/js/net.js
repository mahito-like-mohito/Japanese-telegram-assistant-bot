
let online = true;
const listeners = new Set();

export function isOnline() {
  return online;
}

export function setOnline(value) {
  const next = Boolean(value);
  if (next === online) return;
  online = next;
  for (const listener of listeners) listener(online);
}

export function onOnlineChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
