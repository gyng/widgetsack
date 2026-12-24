// A new widget can land out of view or under another one, which looks as if nothing happened: bring it
// into view and flash it for a second (styled in Stage.css).
import { useEffect, useRef, type RefObject } from 'react';
import type { Rect } from '../../core/layout';
import type { Solved } from '../../core/solve';
import type { EditorState } from './types';

type Options = {
	added: EditorState['justAdded'];
	worldRef: RefObject<HTMLElement | null>;
	solvedRef: RefObject<Solved>;
	/** Called only when asked for: something dropped by the pointer is where the user put it. */
	reveal?: (rect: Rect) => void;
};

const ATTRIBUTE = 'data-just-added';
/** The layout is measured a frame after the edit, so look for a few. */
const TRIES = 12;

export function useJustAdded({ added, worldRef, solvedRef, reveal }: Options): void {
	const seen = useRef(added); // what was added before this editor opened is not news
	const revealRef = useRef(reveal);
	useEffect(() => {
		revealRef.current = reveal;
	});
	useEffect(() => {
		if (!added || added === seen.current) return;
		seen.current = added;
		const { id, pan } = added;
		let element: HTMLElement | null = null;
		let frame = 0;
		let timer: ReturnType<typeof setTimeout>;
		const attempt = (triesLeft: number) => {
			element =
				worldRef.current?.querySelector<HTMLElement>(`[data-w="${id}"], [data-id="${id}"]`) ?? null;
			const rect = solvedRef.current.get(id);
			if ((!element || !rect) && triesLeft > 0) {
				frame = requestAnimationFrame(() => attempt(triesLeft - 1));
				return;
			}
			element?.setAttribute(ATTRIBUTE, '');
			timer = setTimeout(() => element?.removeAttribute(ATTRIBUTE), 1000);
			if (rect && pan) revealRef.current?.(rect);
		};
		attempt(TRIES);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(timer);
			element?.removeAttribute(ATTRIBUTE);
		};
	}, [added, worldRef, solvedRef]);
}
