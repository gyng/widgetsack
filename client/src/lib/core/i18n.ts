// The language of the app's own text. English is written in the source and is the key; other languages come
// from `locales/<language>.json`. What sends text through here is scripts/textPlugin.mjs. Pure.

/** A text, or its forms by what the first value counts (CLDR: `one`, `few`, `many`, `other`). */
export type Message = string | Partial<Record<Intl.LDMLPluralRule, string>>;
export type Messages = Record<string, Message>;

/** The languages to choose from, by their own names. */
export const LANGUAGES = {
	en: 'English',
	de: 'Deutsch',
	es: 'Español',
	fr: 'Français',
	'pt-BR': 'Português (Brasil)',
	ru: 'Русский',
	ja: '日本語',
	ko: '한국어',
	'zh-CN': '简体中文'
} as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language =>
	typeof value === 'string' && Object.hasOwn(LANGUAGES, value);

/** The first of the user's languages that there is. Chinese in traditional characters is not. */
export function languageFor(wanted: readonly string[]): Language {
	for (const tag of wanted) {
		if (isLanguage(tag)) return tag;
		const { language, script } = new Intl.Locale(tag).maximize();
		if (language === 'zh') {
			if (script === 'Hans') return 'zh-CN';
		} else if (language === 'pt') return 'pt-BR';
		else if (isLanguage(language)) return language;
	}
	return 'en';
}

let messages: Messages = {};
let rules = new Intl.PluralRules('en');
let chosen: Language = 'en';
export const language = (): Language => chosen;

/** For `toLocaleString`: how this computer writes dates, or the app's language where that is another one. */
export function dateTag(): string | undefined {
	const system = new Intl.DateTimeFormat().resolvedOptions().locale;
	return languageFor([system]) === chosen ? undefined : chosen;
}

export function setMessages(tag: Language, next: Messages): void {
	chosen = tag;
	messages = next;
	rules = new Intl.PluralRules(tag);
}

/** What a word means follows it, where English has one word for two things: `Clear ## weather`. */
const MEANING = / ## .*$/;
/** `text` in the user's language, with its `{0}` still in it. */
export function messageFor(text: string, count: unknown): string {
	const message = Object.hasOwn(messages, text) ? messages[text] : text.replace(MEANING, '');
	if (typeof message === 'string') return message;
	return message[rules.select(Number(count))] ?? message.other ?? text;
}

/** `text` in the user's language. `{0}` stands for the first value. */
export const t = (text: string, ...values: unknown[]): string =>
	messageFor(text, values[0]).replace(/\{(\d+)\}/g, (all, at: string) =>
		Number(at) < values.length ? String(values[Number(at)] ?? '') : all
	);
