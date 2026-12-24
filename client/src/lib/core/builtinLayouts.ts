// The layouts that come with the app. They are listed with the saved ones and can't be changed.
import { LOCAL_DESKTOP_PRESET_NAME, localDesktopPreset } from './localDesktop';
import { DESKTOP_NAME, desktopPreset } from './desktopPack';
import { STARTER_NAME, starterPreset } from './starterPack';

const BUILTIN_LAYOUTS: ReadonlyMap<string, (mac: boolean) => unknown> = new Map<
	string,
	(mac: boolean) => unknown
>([
	[STARTER_NAME, starterPreset],
	[DESKTOP_NAME, desktopPreset],
	[LOCAL_DESKTOP_PRESET_NAME, localDesktopPreset]
]);

export const BUILTIN_LAYOUT_NAMES = [...BUILTIN_LAYOUTS.keys()];
/** A built-in's name in a list that already says it is built in. */
export const plainName = (name: string) => name.replace(/^Built-in: /, '');
export const isBuiltinLayout = (name: string) => BUILTIN_LAYOUTS.has(name);
/** The file contents of a built-in layout, or null for any other name. */
export function builtinLayout(name: string, mac = false): string | null {
	const make = BUILTIN_LAYOUTS.get(name);
	return make ? JSON.stringify(make(mac)) : null;
}
