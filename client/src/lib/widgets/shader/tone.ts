// Puts the text tone the effect needs on the document, where the theme's tokens live. Studio can run two
// effects at once (the canvas and the theme preview): the last one to speak wins, and leaving hands the
// document back to the other.
import type { Tone } from '../../core/effectScene';

const wanted = new Map<object, Tone>();

export function setTone(owner: object, tone: Tone | null): void {
	wanted.delete(owner);
	if (tone) wanted.set(owner, tone);
	const last = [...wanted.values()].at(-1);
	if (last) document.documentElement.dataset.fxTone = last;
	else delete document.documentElement.dataset.fxTone;
}
