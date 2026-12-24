import { afterEach, expect, it } from 'vitest';
import { focusInTextField } from './textFocus';

afterEach(() => void (document.body.innerHTML = ''));

it.each([
	['<input data-f>', true],
	['<input data-f type="number">', true],
	['<input data-f type="checkbox">', false],
	['<textarea data-f></textarea>', true],
	['<div class="cm-editor"><div data-f tabindex="0"></div></div>', true],
	['<button data-f></button>', false]
])('%s', (html, typing) => {
	document.body.innerHTML = html;
	document.querySelector<HTMLElement>('[data-f]')!.focus();
	expect(focusInTextField()).toBe(typing);
});
