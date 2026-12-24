import { useEffect, useRef, type RefObject } from 'react';

/** The value of the last committed render, for callbacks that run outside one: listeners, timers and
 * gestures. Effects declared after it already see the new value. */
export function useLatest<T>(value: T): RefObject<T> {
	const ref = useRef(value);
	useEffect(() => {
		ref.current = value;
	});
	return ref;
}
