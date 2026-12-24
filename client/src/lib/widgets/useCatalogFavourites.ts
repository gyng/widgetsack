import { useCallback, useEffect, useRef, useState } from 'react';
import { getTemplate } from '../core/templates';

const KEY = 'widgetsack.catalog.favourites';
const CHANGED = 'widgetsack:catalog-favourites';
/** A template that is now listed as the widget it wraps stays a favourite as that. */
function currentKey(key: string): string {
	const type = key.startsWith('template:') && getTemplate(key.slice(9))?.sameAs;
	return type ? `widget:${type}` : key;
}
function readFavourites(): string[] {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(value)
			? [...new Set(value.filter((entry) => typeof entry === 'string').map(currentKey))]
			: [];
	} catch {
		return [];
	}
}
/** One preference across both catalog hosts; writes never affect the layout document. */
export function useCatalogFavourites() {
	const [favourites, setFavourites] = useState(readFavourites);
	const current = useRef(favourites);
	useEffect(() => {
		const update = (next: string[]) => {
			current.current = next;
			setFavourites(next);
		};
		const onStorage = (event: StorageEvent) => {
			if (event.key === KEY || event.key === null) update(readFavourites());
		};
		const onChange = (event: Event) => update((event as CustomEvent<string[]>).detail);
		window.addEventListener('storage', onStorage);
		window.addEventListener(CHANGED, onChange);
		return () => {
			window.removeEventListener('storage', onStorage);
			window.removeEventListener(CHANGED, onChange);
		};
	}, []);
	const toggle = useCallback((key: string) => {
		const next = current.current.includes(key)
			? current.current.filter((value) => value !== key)
			: [...current.current, key];
		current.current = next;
		setFavourites(next);
		try {
			localStorage.setItem(KEY, JSON.stringify(next));
		} catch {
			/* Keep the current session usable. */
		}
		window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
	}, []);
	return { favourites, toggle };
}
