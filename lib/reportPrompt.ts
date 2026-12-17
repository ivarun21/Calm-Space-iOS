/**
 * Shared report flow. The reason picker is a custom modal
 * (ReportReasonHost) because Android Alert only renders a few buttons —
 * six reasons plus Cancel overflowed and some reasons were unreachable.
 * promptReport just publishes the pending request; a mounted
 * ReportReasonHost renders the picker and submits the chosen reason.
 */

import {
  submitReport,
  type ReportInput,
  type ReportReason,
} from '@/lib/userSafety';
import { Alert } from '@/lib/appAlert';

export interface PendingReport {
  input: Omit<ReportInput, 'reason'>;
  onDone?: () => void;
}

let pendingReport: PendingReport | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

export function promptReport(input: Omit<ReportInput, 'reason'>, onDone?: () => void): void {
  pendingReport = { input, onDone };
  notifyListeners();
}

export function getPendingReport(): PendingReport | null {
  return pendingReport;
}

export function subscribeReportPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** reason=null means the user cancelled. Submits and reports the result. */
export async function resolveReportPrompt(reason: ReportReason | null): Promise<void> {
  const pending = pendingReport;
  pendingReport = null;
  notifyListeners();
  if (!pending || !reason) return;
  const ok = await submitReport({ ...pending.input, reason });
  Alert.alert(
    ok ? 'Report submitted' : 'Report not sent',
    ok
      ? 'Thank you. Our team will review this content.'
      : 'Could not send the report. Please check your connection and try again.',
  );
  if (ok) pending.onDone?.();
}

export function promptBlock(
  displayName: string,
  onConfirm: () => void,
): void {
  Alert.alert(
    'Block user',
    `Block ${displayName}? Their old messages will stay visible, but you will not be able to send them new messages until you unblock them from the same menu.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: onConfirm },
    ],
  );
}
