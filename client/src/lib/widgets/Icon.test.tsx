import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import Icon from './Icon';

it('falls back to the help icon for a name it does not know (a plugin can pass any string)', () => {
	const path = (name: string) =>
		render(<Icon name={name} />)
			.container.querySelector('path')!
			.getAttribute('d');
	expect(path('not-an-icon')).toBe(path('help'));
	expect(path('chevron')).not.toBe(path('help'));
});
