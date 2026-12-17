import { Linking } from 'react-native';
import { callHelpline } from '@/lib/callHelpline';
import { subscribeAppAlert, type AppAlertRequest } from '@/lib/appAlert';

jest.mock('react-native', () => ({
  Linking: { openURL: jest.fn() },
}));

describe('callHelpline', () => {
  let alerts: AppAlertRequest[];
  let unsubscribe: () => void;

  beforeEach(() => {
    jest.clearAllMocks();
    alerts = [];
    unsubscribe = subscribeAppAlert((request) => alerts.push(request));
  });
  afterEach(() => unsubscribe());

  it('opens the dialer and shows no alert on success', async () => {
    (Linking.openURL as jest.Mock).mockResolvedValue(undefined);
    await expect(callHelpline('tel:112', '112', 'Emergency')).resolves.toBe(true);
    expect(Linking.openURL).toHaveBeenCalledWith('tel:112');
    expect(alerts).toEqual([]);
  });

  it('alerts with the number when the dialer fails', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValue(new Error('no dialer'));
    await expect(callHelpline('tel:18005990019', '1800-599-0019', 'KIRAN')).resolves.toBe(false);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toBe('Could not open dialer');
    expect(alerts[0].message).toContain('KIRAN');
    expect(alerts[0].message).toContain('1800-599-0019');
  });

  it('falls back to the dialled digits when no display number is given', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValue(new Error('no dialer'));
    await expect(callHelpline('tel:102')).resolves.toBe(false);
    expect(alerts[0].message).toContain('102');
  });
});
