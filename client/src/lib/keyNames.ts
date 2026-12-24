// Shortcut names for the system Studio runs on.
import { appKeys, globalKeys, isMacWebview } from './core/platform';

export const onMac = isMacWebview(navigator.userAgent);
/** A shortcut inside the app. */
export const keys = (chord: string): string => appKeys(chord, onMac);
/** One that works from any app. */
export const anyAppKeys = (chord: string): string => globalKeys(chord, onMac);
