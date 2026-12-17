// Realtime subscribe with catch-up: on (re)connect, reload once so any
// message inserted while the socket was down appears immediately.
export type RealtimeStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED' | string;

export function shouldCatchUp(status: RealtimeStatus): boolean {
  return status === 'SUBSCRIBED';
}
export function shouldRetry(status: RealtimeStatus): boolean {
  return status === 'CHANNEL_ERROR' || status === 'TIMED_OUT';
}

let channelSeq = 0;

/**
 * A channel name unique to this mount. supabase.channel(name) returns
 * the EXISTING channel when the name is already in use, so two mounts
 * of one screen (tab + stack copy, a fast remount, an effect re-run
 * while removeChannel is still awaiting unsubscribe) silently share
 * one channel: bindings pile up on it (every event then reloads the
 * screen several times over), a binding added after join never joins
 * the payload (realtime looks dead), and one mount's cleanup tears
 * the channel down under the other. A per-mount suffix keeps every
 * subscription independent; the base still names the screen/account.
 */
export function uniqueChannelName(base: string): string {
  channelSeq += 1;
  return `${base}:${channelSeq}:${Math.random().toString(36).slice(2, 8)}`;
}
