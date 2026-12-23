// The layouts that come with the app. They are listed with the saved ones and can't be changed.
import { LOCAL_DESKTOP_PRESET_NAME, localDesktopPreset } from './localDesktop';
import { STARTER_NAME, starterPreset } from './starterPack';

const BUILTIN_LAYOUTS: ReadonlyMap<string, () => unknown> = new Map([
	[STARTER_NAME, starterPreset],
	[LOCAL_DESKTOP_PRESET_NAME, localDesktopPreset]
]);

export const BUILTIN_LAYOUT_NAMES = [...BUILTIN_LAYOUTS.keys()];
export const isBuiltinLayout = (name: string) => BUILTIN_LAYOUTS.has(name);
/** The file contents of a built-in layout, or null for any other name. */
export function builtinLayout(name: string): string | null {
	const make = BUILTIN_LAYOUTS.get(name);
	return make ? JSON.stringify(make()) : null;
}
