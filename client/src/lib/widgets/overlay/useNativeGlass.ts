// Puts macOS's own glass behind the widgets that ask for it. It lies under the web view, so it bends the
// real desktop, and macOS keeps it up to date.
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { glassPanes } from '../../core/glass';
import { setGlass } from '../../bridge/glass';
import { glassItems } from '../shader/glassItems';

type Options = {
	/** Some widget wants glass, and nothing is painted over it. */
	on: boolean;
	/** Follow the pointer while widgets are dragged. */
	editMode: boolean;
	worldRef: RefObject<HTMLElement | null>;
	/** This macOS has no such glass. */
	onMissing: () => void;
};

export function useNativeGlass({ on, editMode, worldRef, onMissing }: Options) {
	const sent = useRef('[]');
	const sync = useCallback(() => {
		const world = worldRef.current;
		const items = on && world ? glassItems(world) : [];
		const panes = glassPanes(items, window.innerWidth, window.innerHeight);
		const next = JSON.stringify(panes);
		if (next === sent.current) return;
		sent.current = next;
		setGlass(panes).then(
			(shown) => {
				if (!shown) onMissing();
			},
			(err) => console.warn('set_glass failed', err)
		);
	}, [on, worldRef, onMissing]);

	useEffect(() => {
		sync();
		const world = worldRef.current;
		if (!on || !world) return;
		if (editMode) {
			let frame = requestAnimationFrame(function follow() {
				sync();
				frame = requestAnimationFrame(follow);
			});
			return () => cancelAnimationFrame(frame);
		}
		// Theme and widget styles are a stylesheet beside the world, so its parent is watched.
		let timer = 0;
		const soon = () => {
			timer ||= window.setTimeout(() => {
				timer = 0;
				sync();
			}, 120);
		};
		const watcher = new MutationObserver(soon);
		watcher.observe(world.parentElement!, {
			subtree: true,
			childList: true,
			attributeFilter: ['style', 'class', 'data-hidden']
		});
		window.addEventListener('resize', soon);
		soon();
		return () => {
			clearTimeout(timer);
			watcher.disconnect();
			window.removeEventListener('resize', soon);
		};
	}, [on, editMode, worldRef, sync]);
}
