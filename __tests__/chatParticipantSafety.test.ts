import { parseChatParticipantReference } from '@/lib/chatParticipantSafety';

const validUuid = '8c5e6f0e-3120-47ce-93b9-ae3e91c520dc';

describe('student chat contact resolution', () => {
  it('accepts a complete authenticated-user UUID contact', () => {
    expect(parseChatParticipantReference(validUuid)).toEqual({ kind: 'uuid', id: validUuid });
  });

  it('accepts a numeric registration number without truncation', () => {
    expect(parseChatParticipantReference('00123'))
      .toEqual({ kind: 'registration', registrationNumber: 123 });
  });

  it('rejects malformed UUIDs even if they contain hyphens', () => {
    for(const raw of ['not-a-uuid', '123-456', validUuid + '-extra']) {
      expect(parseChatParticipantReference(raw)).toBeNull();
    }
  });

  it('does not accept parseInt-compatible trailing characters', () => {
    for(const raw of ['123x', '12.3', '1e5', ' -4', '12 34']) {
      expect(parseChatParticipantReference(raw)).toBeNull();
    }
  });

  it('rejects route arrays and missing params', () => {
    expect(parseChatParticipantReference(['123', '456'])).toBeNull();
    expect(parseChatParticipantReference(undefined)).toBeNull();
    expect(parseChatParticipantReference('')).toBeNull();
  });

  it('rejects overflowing registration values', () => {
    expect(parseChatParticipantReference('999999999999999999999')).toBeNull();
  });
});
