// A layout covers every monitor. One of them is open in the editor; the others are kept beside it, so
// that changes to all of them are one draft: saved together, undone together. Overlays edit only their
// own monitor and have no `others`.
import { emptyMonitorLayout, type MonitorLayout } from './layoutTree';

export type Monitors = Readonly<Record<string, MonitorLayout>>;

type Open = { monitor: MonitorLayout; others?: Monitors; theme: string };
type Themes = { themeLock: boolean; globalTheme?: string };

/** The theme a monitor shows when each can have its own. */
export const themeOf = (monitor: MonitorLayout, inherited = '') => monitor.theme ?? inherited;

/** The open monitor as it goes back beside the others, with the theme that was picked for it. */
export function closed(
	{ monitor, theme }: Open,
	{ themeLock, globalTheme }: Themes
): MonitorLayout {
	return themeLock || themeOf(monitor, globalTheme) === theme ? monitor : { ...monitor, theme };
}

/** Put the open monitor back under `from`, and open `to`. */
export function openAnother(
	open: Open,
	from: string,
	to: string,
	themes: Themes,
	/** Shared by the draft and what was saved, so that neither counts as a change. */
	bare: MonitorLayout = emptyMonitorLayout()
): Required<Open> {
	const { [to]: monitor = bare, ...rest } = open.others ?? {};
	return {
		monitor,
		others: { ...rest, [from]: closed(open, themes) },
		theme: themes.themeLock ? open.theme : themeOf(monitor, themes.globalTheme)
	};
}

const inOrder = (_: string, value: unknown) =>
	value && typeof value === 'object' && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
		: value;

/** Whether these hold the same, in whatever order a file has their fields. */
export const sameContent = (a: unknown, b: unknown): boolean =>
	a === b ||
	JSON.stringify(a) === JSON.stringify(b) ||
	JSON.stringify(a, inOrder) === JSON.stringify(b, inOrder);

/** A missing layout is an empty one. */
export function sameLayout(
	a: MonitorLayout = emptyMonitorLayout(),
	b: MonitorLayout = emptyMonitorLayout()
): boolean {
	return sameContent(a, b);
}

/** The monitors whose layout is not the same in both. */
export function changedMonitors(a: Monitors = {}, b: Monitors = {}): string[] {
	if (a === b) return [];
	return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
		(key) => !sameLayout(a[key], b[key])
	);
}

/** Another window saved `file`. Monitors that have no changes here follow it. This gives what a layout is
 * now, and a set of them, for the draft, for what was saved and for every step to undo. */
export function followSaved(now: Monitors, saved: Monitors, file: Monitors) {
	const fresh = new Map<MonitorLayout, MonitorLayout>();
	const added: Record<string, MonitorLayout> = {};
	for (const [key, next] of Object.entries(file)) {
		const was = saved[key];
		if (!sameLayout(now[key], was) || sameLayout(was, next)) continue;
		if (!was) added[key] = next;
		for (const it of [was, now[key]]) if (it) fresh.set(it, next);
	}
	const layout = (it: MonitorLayout): MonitorLayout => fresh.get(it) ?? it;
	// The same set gives the same set: a new one would count as a change.
	const done = new Map<Monitors, Monitors>();
	const set = (monitors: Monitors): Monitors => {
		const known = done.get(monitors);
		if (known) return known;
		const all = { ...added, ...monitors };
		const next = Object.fromEntries(Object.entries(all).map(([key, it]) => [key, layout(it)]));
		const moved = Object.keys(next).some((key) => next[key] !== monitors[key]);
		done.set(monitors, moved ? next : monitors);
		return moved ? next : monitors;
	};
	return { layout, set };
}
