// What a new user has already seen on this machine. Without storage, they see it again.
import { readString, writeString } from '../../../stores/persist';

const MONITOR_TIP = 'widgetsack.studio.firstRunDismissed';
export const WELCOMED = 'widgetsack.studio.welcomed';

/** The hint beside the monitor picker still shows. */
export const isFirstRun = () => readString(MONITOR_TIP) !== '1';
export const dismissFirstRun = () => writeString(MONITOR_TIP, '1');

export const isWelcomed = () => readString(WELCOMED) === '1';
export const markWelcomed = () => writeString(WELCOMED, '1');
