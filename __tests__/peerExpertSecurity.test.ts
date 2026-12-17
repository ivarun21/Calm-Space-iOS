// Peer/expert roles, Biba + Clark-Wilson update, login guard.
import {
  can, meetsAuthLevel, mfaExpectedForRole, permissionNeedsMfa,
} from '@/lib/rbac';
import {
  canAccessSensitiveInbox, canManageAnnouncement, canReadConversation,
  isWellFormedRoleChange,
} from '@/lib/integrity';
import { blockSecondsLeft, loginBlockMessage } from '@/lib/loginGuard';
import { sessionsForStudent, summarizeProviderSessions } from '@/lib/providerSummary';

describe('role permissions (Varun ke roles)', () => {
  it('expert student data dekh sakta hai, help/SOS nahi', () => {
    expect(can('EXPERT', 'students:view')).toBe(true);
    expect(can('EXPERT', 'peers:view')).toBe(true);
    expect(can('EXPERT', 'help:read-all')).toBe(false);
    expect(can('EXPERT', 'sos:view-locations')).toBe(false);
    expect(can('EXPERT', 'users:manage-roles')).toBe(false);
  });
  it('peer booking le sakta hai, announcement nahi', () => {
    expect(can('PEER', 'booking:approve')).toBe(true);
    expect(can('PEER', 'booking:create')).toBe(true);
    expect(can('PEER', 'announcement:publish')).toBe(false);
    expect(can('PEER', 'help:read-all')).toBe(false);
  });
  it('admin full access, sensitive inbox sirf admin', () => {
    expect(can('ADMIN', 'help:read-all')).toBe(true);
    expect(canAccessSensitiveInbox('ADMIN')).toBe(true);
    expect(canAccessSensitiveInbox('EXPERT')).toBe(false);
    expect(canAccessSensitiveInbox('PEER')).toBe(false);
    expect(canAccessSensitiveInbox('STUDENT')).toBe(false);
  });
});

describe('Biba level-wise authentication', () => {
  it('expert/admin ke liye authenticator expected hai', () => {
    expect(mfaExpectedForRole('EXPERT')).toBe(true);
    expect(mfaExpectedForRole('ADMIN')).toBe(true);
    expect(mfaExpectedForRole('STUDENT')).toBe(false);
    expect(mfaExpectedForRole('PEER')).toBe(false);
  });
  it('sensitive permission aal2 maangti hai', () => {
    expect(permissionNeedsMfa('sos:view-locations')).toBe(true);
    expect(permissionNeedsMfa('chat:send')).toBe(false);
    expect(meetsAuthLevel('sos:view-locations', 'aal1')).toBe(false);
    expect(meetsAuthLevel('sos:view-locations', 'aal2')).toBe(true);
    expect(meetsAuthLevel('chat:send', 'aal1')).toBe(true);
  });
});

describe('Clark-Wilson separation of duties', () => {
  it('message sirf dono participants padh sakte hain, admin bhi nahi', () => {
    expect(canReadConversation({ actorId: 'a', senderId: 'a', receiverId: 'b' })).toBe(true);
    expect(canReadConversation({ actorId: 'b', senderId: 'a', receiverId: 'b' })).toBe(true);
    expect(canReadConversation({ actorId: 'admin', senderId: 'a', receiverId: 'b' })).toBe(false);
    expect(canReadConversation({ actorId: null, senderId: 'a', receiverId: 'b' })).toBe(false);
  });
  it('announcement author ya expert/admin sambhal sakta hai', () => {
    expect(canManageAnnouncement({ actorId: 'e1', actorRole: 'EXPERT', authorId: 'e2' })).toBe(true);
    expect(canManageAnnouncement({ actorId: 'a1', actorRole: 'ADMIN', authorId: 'e2' })).toBe(true);
    expect(canManageAnnouncement({ actorId: 's1', actorRole: 'STUDENT', authorId: 's1' })).toBe(false);
    expect(canManageAnnouncement({ actorId: 'p1', actorRole: 'PEER', authorId: 'e2' })).toBe(false);
  });
  it('khud ka role student/peer/expert ke beech, admin kabhi nahi', () => {
    const base = { actorId: 'u1', targetId: 'u1' };
    expect(isWellFormedRoleChange({ ...base, actorRole: 'STUDENT', currentRole: 'STUDENT', newRole: 'PEER' }).ok).toBe(false);
    expect(isWellFormedRoleChange({ ...base, actorRole: 'PEER', currentRole: 'PEER', newRole: 'EXPERT' }).ok).toBe(false);
    expect(isWellFormedRoleChange({ ...base, actorRole: 'EXPERT', currentRole: 'EXPERT', newRole: 'ADMIN' }).ok).toBe(false);
    expect(isWellFormedRoleChange({ actorId: 'e1', actorRole: 'EXPERT', targetId: 'u2', currentRole: 'STUDENT', newRole: 'PEER' }).ok).toBe(false);
    expect(isWellFormedRoleChange({ actorId: 'a1', actorRole: 'ADMIN', targetId: 'u2', currentRole: 'STUDENT', newRole: 'PEER' }).ok).toBe(true);
  });
});

describe('login guard 1-minute block', () => {
  it('seconds left sahi ginata hai', () => {
    const now = Date.parse('2026-12-16T00:00:00Z');
    expect(blockSecondsLeft('2026-12-16T00:01:00Z', now)).toBe(60);
    expect(blockSecondsLeft('2026-12-15T23:59:00Z', now)).toBe(0);
    expect(blockSecondsLeft(null, now)).toBe(0);
    expect(blockSecondsLeft('garbage', now)).toBe(0);
  });
  it('message saaf hai', () => {
    expect(loginBlockMessage(60)).toContain('60 seconds');
    expect(loginBlockMessage(1)).toContain('1 second');
  });
});

describe('provider summary', () => {
  const sessions = [
    { student_id: 's1', session_date: '2026-12-16', status: 'pending' },
    { student_id: 's1', session_date: '2026-12-15', status: 'approved' },
    { student_id: 's2', session_date: '2026-12-16', status: 'approved' },
    { student_id: 's3', session_date: '2026-12-16', status: 'rejected' },
  ];
  it('aaj/pending/approved/students ginata hai', () => {
    expect(summarizeProviderSessions(sessions, '2026-12-16'))
      .toEqual({ today: 2, pending: 1, approved: 2, uniqueStudents: 3 });
  });
  it('returning student pehchanta hai', () => {
    expect(sessionsForStudent(sessions, sessions[0])).toBe(2);
    expect(sessionsForStudent(sessions, sessions[2])).toBe(1);
  });
});
