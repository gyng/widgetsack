// Something that opens in place and first has to read what it shows. It stays out of the page until it
// has, and then takes all of its room at once, instead of growing under the pointer.
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode
} from 'react';

/** Longer than reading a settings file takes. After this it shows as it is. */
export const HOLD_MS = 1000;

const Hold = createContext<() => () => void>(() => () => undefined);

/** For what is inside: call it in the first effect, and call what it returns once everything is there. */
export const useHold = () => useContext(Hold);

/** `onShown` runs once, when it has its room in the page. */
export default function OpensWhole({
	onShown,
	children
}: {
	onShown?: () => void;
	children: ReactNode;
}) {
	const [shown, setShown] = useState(false);
	const holds = useRef(0);
	const hold = useCallback(() => {
		let held = true;
		holds.current++;
		return () => {
			if (!held) return;
			held = false;
			if (--holds.current === 0) setShown(true);
		};
	}, []);
	// After the effects of what is inside, so its holds are there.
	useEffect(() => {
		if (!holds.current) setShown(true);
		const timer = setTimeout(() => setShown(true), HOLD_MS);
		return () => clearTimeout(timer);
	}, []);
	const tell = useRef(onShown);
	useLayoutEffect(() => {
		if (shown) tell.current?.();
	}, [shown]);
	return (
		<Hold.Provider value={hold}>
			<div hidden={!shown}>{children}</div>
		</Hold.Provider>
	);
}
