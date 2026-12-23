import { useLayoutEffect, useState } from 'react';

/** What the page's current theme gives each custom property, so a field can show the value it would
 *  replace. Read after every commit, because the theme is a stylesheet and not a prop. */
export function useThemeValues(keys: readonly string[]): Record<string, string> {
	const [values, setValues] = useState<Record<string, string>>({});
	// It settles after one extra render: state is set only when a value really changed.
	// oxlint-disable-next-line react-hooks/exhaustive-deps
	useLayoutEffect(() => {
		const style = getComputedStyle(document.documentElement);
		const next = Object.fromEntries(keys.map((key) => [key, style.getPropertyValue(key).trim()]));
		if (keys.some((key) => (values[key] ?? '') !== next[key])) setValues(next);
	});
	return values;
}
