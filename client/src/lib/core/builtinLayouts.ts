// The layouts that come with the app: the sets a new user can pick, and one from before them. They are
// listed with the saved ones and can't be changed.
import type { MonitorLayout } from './layoutTree';
import { LOCAL_DESKTOP_PRESET_NAME, localDesktopMonitor } from './localDesktop';
import { packLayout } from './savedLayout';
import { WELCOME_SETS } from './welcome';

type Builtin = { about: string; make: () => MonitorLayout };
const PREFIX = 'Built-in: ';
const BUILTIN_LAYOUTS: ReadonlyMap<string, Builtin> = new Map<string, Builtin>([
	...WELCOME_SETS.filter(({ id }) => id !== 'empty').map((set): [string, Builtin] => [
		PREFIX + set.name,
		set
	]),
	[
		LOCAL_DESKTOP_PRESET_NAME,
		{ about: 'From earlier versions, in rows', make: localDesktopMonitor }
	]
]);

export const BUILTIN_LAYOUT_NAMES = [...BUILTIN_LAYOUTS.keys()];
/** A built-in's name in a list that already says it is built in. */
export const plainName = (name: string) =>
	name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name;
export const isBuiltinLayout = (name: string) => BUILTIN_LAYOUTS.has(name);
/** What is in it, in a few words. Nothing for any other name. */
export const aboutBuiltin = (name: string) => BUILTIN_LAYOUTS.get(name)?.about;
/** The file contents of a built-in layout, or null for any other name. */
export function builtinLayout(name: string): string | null {
	const layout = BUILTIN_LAYOUTS.get(name);
	return layout ? JSON.stringify(packLayout(layout.make(), name)) : null;
}
