import { expect, it } from 'vitest';
import { keepCopied, readCopied } from './clipboard';

it('keeps what was copied last', () => {
	expect(readCopied()).toBeNull();
	const copied = { free: [], flow: [] };
	keepCopied(copied);
	expect(readCopied()).toBe(copied);
	keepCopied(null);
	expect(readCopied()).toBeNull();
});
