// Automatic reconnects of a desktop session after a drop (the autoReconnect
// view pref). A chain of attempts outlives the component: every attempt is a
// remount, ours or the host's (onReconnect), so the count lives here, keyed by
// server and device.

/** Pause before each attempt; the chain gives up after the last one (about 2 minutes in all). */
export const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 30_000, 30_000] as const;
/** A session that stayed up this long starts a new chain when it drops. */
export const RECONNECT_STABLE_MS = 30_000;

const chains = new Map<string, number>();

export function reconnectKey(serverKey: string, peerId: string): string {
  return `${serverKey}|${peerId}`;
}

/** A chain is running: the session that just ended was one of its attempts. */
export function reconnectPending(key: string): boolean {
  return chains.has(key);
}

/** The next attempt, or null once the chain is used up (it is then cleared). */
export function nextReconnect(key: string): { attempt: number; total: number; delayMs: number } | null {
  const done = chains.get(key) ?? 0;
  if (done >= RECONNECT_DELAYS_MS.length) {
    chains.delete(key);
    return null;
  }
  chains.set(key, done + 1);
  return { attempt: done + 1, total: RECONNECT_DELAYS_MS.length, delayMs: RECONNECT_DELAYS_MS[done]! };
}

export function clearReconnect(key: string): void {
  chains.delete(key);
}
