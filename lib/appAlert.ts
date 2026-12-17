// Calm in-app dialogs. Same call shape as the platform alert so every
// screen keeps working, but the popup itself is our own soft purple
// design (see AppAlertHost) instead of the Android system dialog.

export type AppAlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

export type AppAlertRequest = {
  id: number;
  title: string;
  message?: string;
  buttons: AppAlertButton[];
};

type Listener = (request: AppAlertRequest) => void;

/**
 * Most dialogs that may wait behind the one on screen. Polling screens
 * alert on every failed refresh; without a cap (and duplicate drops)
 * the queue grows while the user reads the first dialog, and then
 * they must tap through a stack of identical errors — the app feels
 * hung. Newest distinct dialogs win; repeats of a waiting/showing
 * dialog are dropped.
 */
export const MAX_QUEUED_ALERTS = 3;

function sameAlert(a: AppAlertRequest, b: AppAlertRequest): boolean {
  return a.title === b.title && (a.message ?? '') === (b.message ?? '');
}

/**
 * Decide whether `request` joins `queue` behind `current`. Returns
 * the next queue (unchanged when the request is a duplicate of the
 * showing or a waiting dialog). Pure so the host and the pre-host
 * queue share one rule and it can be unit-tested.
 */
export function enqueueAlert(
  queue: readonly AppAlertRequest[],
  current: AppAlertRequest | null,
  request: AppAlertRequest,
  maxQueued: number = MAX_QUEUED_ALERTS,
): AppAlertRequest[] {
  if (current && sameAlert(current, request)) return [...queue];
  if (queue.some((waiting) => sameAlert(waiting, request))) return [...queue];
  const next = [...queue, request];
  return next.length > maxQueued ? next.slice(next.length - maxQueued) : next;
}

let listener: Listener | null = null;
let nextId = 1;
let queue: AppAlertRequest[] = [];

export function subscribeAppAlert(fn: Listener): () => void {
  listener = fn;
  const pending = queue;
  queue = [];
  pending.forEach((request) => fn(request));
  return () => {
    if (listener === fn) listener = null;
  };
}

function show(title: string, message?: string, buttons?: AppAlertButton[]) {
  const request: AppAlertRequest = {
    id: nextId++,
    title: title ?? '',
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
  };
  if (listener) listener(request);
  else queue = enqueueAlert(queue, null, request);
}

export const Alert = { alert: show };
export default Alert;
