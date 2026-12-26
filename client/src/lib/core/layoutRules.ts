// When a saved layout shows in place of a monitor's own (widgetsack/src/layout_switch.rs decides and
// says which). Pure: the rules, and how Studio words them.
import type { MonitorLayout } from './layoutTree';
import { exeBasename } from './windowMatch';

/** Mirrors `When` in layout_switch.rs. Times are minutes after midnight, days count from Sunday, and no
 * day is every day. */
export type LayoutWhen =
	| { kind: 'asked' }
	| { kind: 'time'; from: number; to: number; days: number[] }
	| { kind: 'app'; exe: string }
	| { kind: 'fullscreen' };

/** Mirrors `LayoutRule` in layout_switch.rs. */
export type LayoutRule = {
	id: string;
	layout: string;
	/** The monitor's key in widgets.json. */
	monitor: string;
	when: LayoutWhen;
	hotkey: string | null;
};

export const startWhen = (kind: LayoutWhen['kind']): LayoutWhen => {
	if (kind === 'time') return { kind, from: 22 * 60, to: 7 * 60, days: [] };
	if (kind === 'app') return { kind, exe: '' };
	return { kind };
};

export const newRule = (layout: string, monitor: string): LayoutRule => ({
	id: `switch-${crypto.randomUUID().slice(0, 8)}`,
	layout,
	monitor,
	when: startWhen('asked'),
	hotkey: null
});

/** As a time field has it: "07:05". */
export const clockText = (minutes: number): string =>
	[Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** Null for a time field that isn't filled in. */
export function clockMinutes(text: string): number | null {
	const [, hours, minutes] = /^(\d\d):(\d\d)/.exec(text) ?? [];
	return hours === undefined ? null : Number(hours) * 60 + Number(minutes);
}

/** Add a day, or take it out. */
export const toggleDay = (days: readonly number[], day: number): number[] =>
	days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);

/** The line under a rule's name. */
export function whenText({ when, hotkey }: Pick<LayoutRule, 'when' | 'hotkey'>): string {
	const by = {
		asked: () => (hotkey ? '' : 'From the tray'),
		time: (w: LayoutWhen & { kind: 'time' }) => `${clockText(w.from)}–${clockText(w.to)}`,
		app: (w: LayoutWhen & { kind: 'app' }) =>
			w.exe ? `While ${exeBasename(w.exe)} is open` : 'No app yet',
		fullscreen: () => 'While an app is full screen'
	}[when.kind] as (w: LayoutWhen) => string;
	return [by(when), hotkey].filter(Boolean).join(', ');
}

/** Shortcuts nothing else in widgetsack uses. */
const HOTKEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Ctrl+Alt+${n}`);
/** Those that `rule` can have: no other rule's, and always its own. */
export function freeHotkeys(rules: readonly LayoutRule[], rule: LayoutRule): string[] {
	const taken = new Set(rules.filter((other) => other.id !== rule.id).map((other) => other.hotkey));
	const free = HOTKEYS.filter((keys) => !taken.has(keys));
	return rule.hotkey && !free.includes(rule.hotkey) ? [rule.hotkey, ...free] : free;
}

/** What the overlays show: each monitor's own layout, or the saved one that is in its place. */
export const withShown = (
	own: Readonly<Record<string, MonitorLayout>>,
	shown: Readonly<Record<string, MonitorLayout>>
): Record<string, MonitorLayout> => ({ ...own, ...shown });
