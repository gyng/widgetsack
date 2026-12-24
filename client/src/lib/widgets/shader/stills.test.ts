import { afterEach, expect, it, vi } from 'vitest';
import { holdStills, registerStill } from './stills';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function layer(draw = vi.fn()) {
	const canvas = document.createElement('canvas');
	Object.defineProperty(canvas, 'clientWidth', { value: 300 });
	document.body.append(canvas);
	return { canvas, draw, forget: registerStill(canvas, draw) };
}

it('lays a copy over each layer for a moment, and never lets it outlive the layer', () => {
	vi.useFakeTimers();
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
		drawImage: vi.fn()
	} as never);
	const { canvas, draw, forget } = layer();
	const count = () => document.querySelectorAll('canvas').length;
	holdStills();
	holdStills(); // still held: no second copy
	expect(draw).toHaveBeenCalledOnce();
	expect([count(), canvas.style.visibility]).toEqual([2, 'hidden']);
	vi.advanceTimersByTime(3000);
	expect([count(), canvas.style.visibility]).toEqual([1, '']);

	holdStills();
	forget();
	expect([count(), canvas.style.visibility]).toEqual([1, '']);
	holdStills();
	expect(count()).toBe(1);
});
