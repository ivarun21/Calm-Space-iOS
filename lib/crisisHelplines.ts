// India crisis helplines pinned at the top of the SOS screens
// (Play health-app policy: clear route to crisis help).

export interface CrisisHelpline {
  id: string;
  name: string;
  /** Number as displayed to the user. */
  displayNumber: string;
  /** Digits-only form used in the tel: link. */
  dialNumber: string;
  description: string;
}

export const CRISIS_HELPLINES: readonly CrisisHelpline[] = [
  {
    id: 'emergency-112',
    name: 'Emergency',
    displayNumber: '112',
    dialNumber: '112',
    description: 'Police, fire and ambulance — 24/7 across India',
  },
  {
    id: 'tele-manas',
    name: 'Tele-MANAS',
    displayNumber: '14416',
    dialNumber: '14416',
    description: 'Government mental-health helpline — 24/7, free',
  },
  {
    id: 'kiran',
    name: 'KIRAN',
    displayNumber: '1800-599-0019',
    dialNumber: '18005990019',
    description: 'Mental-health rehabilitation helpline — 24/7, free',
  },
] as const;

export function crisisHelplineTelUrl(helpline: CrisisHelpline): string {
  return `tel:${helpline.dialNumber}`;
}

/**
 * Short medical disclaimer shown where support is offered (expert
 * booking, peer support, learning resources, sign-in/registration).
 * Calm Space supports wellbeing; it does not diagnose or treat.
 */
export const MEDICAL_DISCLAIMER_TEXT =
  'Calm Space is not a medical device and does not diagnose, treat, ' +
  'cure, or prevent any medical condition. It supports your wellbeing ' +
  'and is not a substitute for professional medical advice. Please ' +
  'consult a healthcare professional for medical advice, diagnosis, ' +
  'or treatment. If you are in crisis, call 112 or Tele-MANAS on 14416.';
