import {
  CRISIS_HELPLINES,
  MEDICAL_DISCLAIMER_TEXT,
  crisisHelplineTelUrl,
} from '@/lib/crisisHelplines';
import { isSafeExternalUrl } from '@/lib/externalLinkSafety';

jest.mock('react-native', () => ({
  Linking: { openURL: jest.fn().mockResolvedValue(undefined) },
}));

describe('CRISIS_HELPLINES', () => {
  it('pins 112, Tele-MANAS 14416 and KIRAN in that order', () => {
    expect(CRISIS_HELPLINES.map((h) => h.dialNumber)).toEqual([
      '112',
      '14416',
      '18005990019',
    ]);
    expect(CRISIS_HELPLINES[1].name).toContain('Tele-MANAS');
    expect(CRISIS_HELPLINES[2].displayNumber).toBe('1800-599-0019');
  });

  it('builds tel: links the external-link allowlist accepts', () => {
    for (const helpline of CRISIS_HELPLINES) {
      expect(crisisHelplineTelUrl(helpline)).toBe(`tel:${helpline.dialNumber}`);
      expect(isSafeExternalUrl(crisisHelplineTelUrl(helpline))).toBe(true);
    }
  });
});

describe('MEDICAL_DISCLAIMER_TEXT', () => {
  it('says the app is not a substitute for treatment and gives crisis numbers', () => {
    expect(MEDICAL_DISCLAIMER_TEXT).toContain(
      'not a medical device and does not diagnose, treat, cure, or prevent any medical condition'
    );
    expect(MEDICAL_DISCLAIMER_TEXT).toContain('not a substitute');
    expect(MEDICAL_DISCLAIMER_TEXT).toContain('112');
    expect(MEDICAL_DISCLAIMER_TEXT).toContain('14416');
  });
});
