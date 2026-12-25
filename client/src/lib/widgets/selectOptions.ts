// Pure helpers for the shared <Select> control (kept out of the component so the matching/typeahead
// logic is unit-testable without a DOM). An option's `value` is what's stored; `label` is shown; the
// optional `hint` is dim secondary text (e.g. a sensor's raw id next to its friendly name); the
// optional `swatch` shows a leading colour chip (the theme picker — see ColorSwatch).

import type { Swatch } from '../core/tokens';

export type SelectOption = {
	value: string;
	label: string;
	hint?: string;
	disabled?: boolean;
	/** Other words it is found by. */
	words?: string;
	/** Shown in place of the hint, read each time the list is drawn. */
	now?: () => string;
	/** Options that follow each other and share this get one heading. */
	group?: string;
	swatch?: Swatch;
};

/**
 * Case-insensitive typeahead filter over label + value + hint. An empty/blank query returns every
 * option (original order preserved), so opening the menu shows the full list.
 */
export function filterOptions(options: SelectOption[], query: string): SelectOption[] {
	const q = query.trim().toLowerCase();
	if (!q) return options;
	return options.filter(
		(o) =>
			o.label.toLowerCase().includes(q) ||
			o.value.toLowerCase().includes(q) ||
			(o.hint?.toLowerCase().includes(q) ?? false) ||
			(o.words?.split(' ').some((word) => word.startsWith(q)) ?? false)
	);
}

/** The option matching a stored value, or null. */
export function optionFor(options: SelectOption[], value: string): SelectOption | null {
	return options.find((o) => o.value === value) ?? null;
}

/** What a combobox input shows for a value: its option's label. One that is not listed shows as it is
 * where any text is allowed. With `raw` that goes for all of them, as each key typed is the value. */
export function displayValue(
	options: SelectOption[],
	value: string,
	allowCustom: boolean,
	raw = allowCustom
): string {
	return raw ? value : (optionFor(options, value)?.label ?? (allowCustom ? value : ''));
}

/** The value for typed text: that of the option with this value or label. Otherwise the text itself where
 * it reads as an id or finds nothing, and null for a word that only finds options. */
export function typedValue(options: SelectOption[], text: string): string | null {
	const typed = text.trim();
	const label = typed.toLowerCase();
	const known = optionFor(options, typed) ?? options.find((o) => o.label.toLowerCase() === label);
	if (known) return known.value;
	const isId = !typed || /[.:]/.test(typed);
	return isId || !filterOptions(options, typed).length ? typed : null;
}
