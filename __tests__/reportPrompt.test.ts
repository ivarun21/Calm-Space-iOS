/**
 * Report reason picker flow: promptReport publishes a pending request for
 * the custom modal host instead of a 7-button Android Alert.
 */
const mockSubmitReport = jest.fn();
const mockAlert = jest.fn();

jest.mock('@/lib/appAlert', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
}));

jest.mock('@/lib/userSafety', () => ({
  REPORT_REASONS: ['Spam or scam', 'Other'],
  submitReport: (...args: unknown[]) => mockSubmitReport(...args),
}));

import {
  getPendingReport,
  promptReport,
  resolveReportPrompt,
  subscribeReportPrompt,
} from '@/lib/reportPrompt';

const INPUT = {
  reporterId: '11111111-1111-4111-8111-111111111111',
  targetType: 'post' as const,
  targetId: 'post-1',
  reportedUserId: '22222222-2222-4222-8222-222222222222',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSubmitReport.mockResolvedValue(true);
});

it('publishes the pending report for the modal host', async () => {
  const listener = jest.fn();
  const unsubscribe = subscribeReportPrompt(listener);
  promptReport(INPUT);
  expect(listener).toHaveBeenCalled();
  expect(getPendingReport()?.input).toEqual(INPUT);
  await resolveReportPrompt(null);
  expect(getPendingReport()).toBeNull();
  expect(mockSubmitReport).not.toHaveBeenCalled();
  unsubscribe();
});

it('submits the chosen reason and fires onDone only on success', async () => {
  const onDone = jest.fn();
  promptReport(INPUT, onDone);
  await resolveReportPrompt('Spam or scam');
  expect(mockSubmitReport).toHaveBeenCalledWith({ ...INPUT, reason: 'Spam or scam' });
  expect(onDone).toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith(
    'Report submitted',
    expect.any(String),
  );
});

it('does not fire onDone when submission fails', async () => {
  mockSubmitReport.mockResolvedValue(false);
  const onDone = jest.fn();
  promptReport(INPUT, onDone);
  await resolveReportPrompt('Other');
  expect(onDone).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith('Report not sent', expect.any(String));
});
