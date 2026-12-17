import { activityLabel } from '@/lib/integrity';

describe('activity log labels', () => {
  it('labels every recorded activity in plain words', () => {
    expect(activityLabel('announcement.edit')).toBe('Announcement edited');
    expect(activityLabel('announcement.delete')).toBe('Announcement deleted');
    expect(activityLabel('booking.decide')).toBe('Booking decided');
    expect(activityLabel('role.change')).toBe('Role changed');
    expect(activityLabel('auth.login')).toBe('Signed in');
    expect(activityLabel('report.create')).toBe('Report submitted');
    expect(activityLabel('user.block')).toBe('User blocked');
    expect(activityLabel('account.delete')).toBe('Account deleted');
  });

  it('falls back to the raw action for unknown entries', () => {
    expect(activityLabel('something.new')).toBe('something.new');
  });
});
