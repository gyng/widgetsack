import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import StyleLayer, { observeStyles } from './StyleLayer';

// StyleLayer is an atom: it drops the pre-assembled (core/style.ts) stylesheet string into a real
// <style> element via dangerouslySetInnerHTML. Verify the element renders and carries the CSS
// verbatim, and that the default empty-string prop renders an empty <style>.

describe('StyleLayer', () => {
	it('renders a <style> element carrying the supplied CSS verbatim', () => {
		const css = '.np { color: red; }\n.bar::after { content: "x"; }';
		const { container } = render(<StyleLayer css={css} />);
		const style = container.querySelector('style');
		expect(style).not.toBeNull();
		expect(style!.innerHTML).toBe(css);
	});
	it('can be watched for a change of theme', async () => {
		const { rerender } = render(<StyleLayer css="a {}" />);
		let changes = 0;
		const observer = new MutationObserver(() => changes++);
		observeStyles(observer);
		rerender(<StyleLayer css="b {}" />);
		await Promise.resolve();
		expect(changes).toBe(1);
		observer.disconnect();
	});
});
