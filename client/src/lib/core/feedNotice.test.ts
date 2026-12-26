import { expect, it } from 'vitest';
import { feedNotice } from './feedNotice';

it.each([
	[null, 'Set me up'],
	['connecting', 'Loading…'],
	['error', 'Unavailable. Check your connection.'],
	['connected', 'Nothing']
])('says why there is nothing to show when the status is %s', (status, said) => {
	expect(feedNotice(status, { setup: 'Set me up', empty: 'Nothing' })).toBe(said);
});
