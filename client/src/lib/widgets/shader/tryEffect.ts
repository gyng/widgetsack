// Compiles an effect and measures it away from the screen: before an agent's theme is saved, and while
// one is edited.
import type { Effect, EffectTrial } from '../../core/effect';
import { tooSlow } from '../../core/effectGuard';
import type { Picture } from '../../core/effectScene';
import { currentWindowLabel } from '../../bridge/studioWindow';
import { EffectRenderer, EffectSourceError, type EffectFrame } from './effectRenderer';
import { beginTrial, effectBlocked, endTrial, reportTrouble } from './effectState';
import { loadPicture, paintPicture } from './picture';

/** `size` in canvas pixels, `width` in CSS pixels. */
export async function tryEffect(
	effect: Effect,
	size: { w: number; h: number },
	width: number,
	picture: Picture | null
): Promise<EffectTrial> {
	const known = effectBlocked(effect.hash);
	if (known) return { refused: `This exact code is off. ${known}` };
	const paper = await loadPicture(picture);
	const label = currentWindowLabel();
	let renderer: EffectRenderer;
	beginTrial(label, effect.hash);
	try {
		renderer = new EffectRenderer(document.createElement('canvas'), effect);
	} catch (error) {
		endTrial(label);
		if (error instanceof EffectSourceError) return { errors: error.errors };
		return { refused: error instanceof Error ? error.message : String(error) };
	}
	try {
		const { w, h } = size;
		if (paper) renderer.setPicture(paintPicture(paper, w, h, w / width));
		const frame: EffectFrame = {
			time: 100,
			hour: 14,
			light: false,
			solid: false,
			width,
			corner: 12,
			pointer: null,
			widgets: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }],
			room: [80],
			sensors: effect.sensors.map(() => 0.4),
			values: effect.values
		};
		const ms = renderer.trial(frame, w, h);
		if (typeof ms === 'string') {
			if (renderer.lost) reportTrouble(effect.hash, 'lost', ms);
			return { refused: ms };
		}
		if (tooSlow(ms))
			return {
				refused: `It is too slow: ${Math.round(ms)} ms per frame. If the graphics card is busy with something else, try again later.`
			};
		return {
			msPerFrame: Math.round(ms * 10) / 10,
			changePerSecond: effect.still ? 0 : Math.round(renderer.changePerSecond(frame) * 100) / 100,
			drawn: renderer.visible(frame)
		};
	} finally {
		endTrial(label);
		renderer.dispose();
	}
}
