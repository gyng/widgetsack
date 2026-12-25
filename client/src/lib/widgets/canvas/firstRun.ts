// What a new user has already seen on this machine. Without storage, they see it again.
import { readString, writeString } from '../../../stores/persist';

export const WELCOMED = 'widgetsack.studio.welcomed';

export const isWelcomed = () => readString(WELCOMED) === '1';
export const markWelcomed = () => writeString(WELCOMED, '1');
