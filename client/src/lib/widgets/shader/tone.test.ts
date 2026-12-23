import { expect, it } from 'vitest';
import { setTone } from './tone';

const tone = () => document.documentElement.dataset.fxTone;

it('follows the last effect, and falls back to the other one when it leaves', () => {
	const [stage, preview] = [{}, {}];
	setTone(stage, 'light');
	setTone(preview, 'dark');
	expect(tone()).toBe('dark');
	setTone(preview, null);
	expect(tone()).toBe('light');
	setTone(stage, null);
	expect(tone()).toBeUndefined();
});
