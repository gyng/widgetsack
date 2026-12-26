// Turns the raw lower-case names in widget metas into sentence case for display.
import type { ConfigField } from '../../core/widget';
import { t } from '../../core/i18n';

const ACRONYM = /^(url|css|html|cpu|gpu|id)\b/;

export const sentence = (text: string): string =>
	ACRONYM.test(text)
		? text.replace(ACRONYM, (word) => word.toUpperCase())
		: text.charAt(0).toUpperCase() + text.slice(1);

/** An option is often a code ("btt", "mm:ss", "no-referrer"). Only plain words change. */
export const optionLabel = (option: string): string =>
	/^[a-z ]{3,}$/.test(option) && /[aeiou]/.test(option) ? sentence(t(option)) : t(option);

/** Named choices can keep a short code or a number in the saved widget. */
export const selectOptions = (field: Extract<ConfigField, { kind: 'select' }>) =>
	field.options.map((value) => ({
		value,
		label: field.optionLabels?.[value] ?? optionLabel(value)
	}));

export const textOf = (value: unknown): string =>
	value === undefined || value === null ? '' : String(value);
