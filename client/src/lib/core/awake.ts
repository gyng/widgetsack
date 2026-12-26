// Keep awake: the computer doesn't fall asleep by itself. The app holds the request (widgetsack/src/awake.rs).
import { dateTag, t } from './i18n';

/** Mirrors `Status` in widgetsack/src/awake.rs. */
export type AwakeStatus = {
	active: boolean;
	/** The screen stays on too. */
	screen: boolean;
	/** When it ends, in Unix milliseconds. Null until turned off. */
	until_ms: number | null;
};

export const ASLEEP: AwakeStatus = { active: false, screen: false, until_ms: null };

/** Its item in the tray menu, the same for every Keep awake widget. Mirrored in widgetsack/src/menubar.rs. */
export const KEEP_AWAKE_ITEM = 'app:keepawake';

/** What the widget says beside its name. Another day than today is named. */
export function awakeText(
	{ active, until_ms }: AwakeStatus,
	now: Date,
	locale = dateTag()
): string {
	if (!active) return t('Off');
	if (until_ms === null) return t('On');
	const end = new Date(until_ms);
	const today = end.toDateString() === now.toDateString();
	return `Until ${end.toLocaleString(locale, {
		...(today ? {} : { weekday: 'short' }),
		hour: 'numeric',
		minute: '2-digit'
	})}`;
}
