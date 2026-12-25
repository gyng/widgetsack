import { useEffect, useRef, useState } from 'react';

/** How long a row that was scrolled away goes on being read, so that scrolling back starts nothing again. */
export const LINGER_MS = 60_000;

/** Keep catalog rows mounted, but request values only while they are on screen, or were a moment ago. */
export function useSensorRowVisibility() {
	const ref = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
	// Shown at least once, so what is known about it stays.
	const [seen, setSeen] = useState(visible);
	useEffect(() => {
		if (typeof IntersectionObserver === 'undefined') return;
		let alive = true;
		let leaving: ReturnType<typeof setTimeout> | undefined;
		const observer = new IntersectionObserver((entries) => {
			if (!alive) return;
			clearTimeout(leaving);
			// The last one is how it is now.
			if (entries.at(-1)!.isIntersecting) {
				setVisible(true);
				setSeen(true);
			} else leaving = setTimeout(() => setVisible(false), LINGER_MS);
		});
		// The ref belongs to the row rendered by SensorRow; it is attached before this effect runs.
		observer.observe(ref.current!);
		return () => {
			alive = false;
			clearTimeout(leaving);
			observer.disconnect();
		};
	}, []);
	return { ref, visible, seen };
}
