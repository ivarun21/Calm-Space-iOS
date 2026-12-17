import { sanitizeDeepLinkPath } from '@/lib/deepLinkSafety';

// Expo Router calls this for every incoming system/deep link before
// navigation. Unknown routes and smuggled params never reach a screen.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    return sanitizeDeepLinkPath(path);
  } catch {
    return '/';
  }
}
