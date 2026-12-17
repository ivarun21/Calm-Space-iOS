// SOS helpline taps: open the dialer, and if that fails (no dialer
// app, OS refusal) tell the user the number to dial manually instead
// of failing silently — on an emergency screen a dead tap is the
// worst outcome.

import { Alert } from '@/lib/appAlert';
import { openExternalUrl } from '@/lib/externalLinkSafety';

/**
 * Call a helpline given its tel: URL. `displayNumber` is the number as
 * shown on screen (falls back to the dialled digits); it is what the
 * failure alert asks the user to dial by hand. Returns true when the
 * dialer opened.
 */
export async function callHelpline(
  telUrl: string,
  displayNumber?: string,
  name?: string,
): Promise<boolean> {
  let opened = false;
  try {
    opened = await openExternalUrl(telUrl);
  } catch {
    opened = false;
  }
  if (!opened) {
    const number = displayNumber?.trim() || telUrl.replace(/^tel:/, '');
    Alert.alert(
      'Could not open dialer',
      `Please call ${name ? `${name} on ` : ''}${number} manually.`,
    );
  }
  return opened;
}
