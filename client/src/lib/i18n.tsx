// The app's language: which one, its texts, and text with elements in it. scripts/textPlugin.mjs sends the
// source's texts through `t` and `tx`. Texts that are made when a module loads are in the language from the
// start, so `startLanguage` comes before the app, and another language opens the windows again.
import { Fragment, type ReactNode } from 'react';
import {
	isLanguage,
	language,
	languageFor,
	messageFor,
	setMessages,
	t,
	type Language,
	type Messages
} from './core/i18n';
import { readString, writeString } from '../stores/persist';

export { t };

const KEY = 'widgetsack.language';
const files = import.meta.glob<{ default: Messages }>('../locales/*.json');

/** What the user chose; null follows the system. */
export function chosenLanguage(): Language | null {
	const saved = readString(KEY);
	return isLanguage(saved) ? saved : null;
}
export const systemLanguage = (): Language => languageFor(navigator.languages);
export const chooseLanguage = (language: Language | null): void =>
	writeString(KEY, language ?? 'system');

export const reloadWindow = (): void => location.reload();
/** Load this window again when another one chose a language. */
export function followLanguage(): void {
	addEventListener('storage', (event) => {
		if (event.key === KEY && (chosenLanguage() ?? systemLanguage()) !== language()) reloadWindow();
	});
}

export async function startLanguage(): Promise<void> {
	const wanted = chosenLanguage() ?? systemLanguage();
	document.documentElement.lang = wanted;
	const load = files[`../locales/${wanted}.json`];
	setMessages(wanted, load ? (await load()).default : {});
}

/** `t` for a text with elements in it: `{0}` stands for the first one. */
export function tx(text: string, ...values: ReactNode[]): ReactNode {
	const parts = messageFor(text, values[0]).split(/\{(\d+)\}/);
	// Every second one is a number.
	const shown = parts.map((part, i) => (i % 2 ? values[Number(part)] : part));
	if (shown.every((part) => part === null || typeof part !== 'object'))
		return shown.map(textOf).join('');
	return shown.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}
/** As React shows it. */
const textOf = (part: ReactNode): string =>
	part === null || part === undefined || typeof part === 'boolean' ? '' : String(part);
