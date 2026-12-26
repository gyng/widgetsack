// What a build does to the source (scripts/textPlugin.mjs) must not reach the names the groups are found by.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { translated } from '../../../scripts/textPlugin.mjs';

it('keeps the order of the groups in every language', () => {
	const source = readFileSync(new URL('catalogGroups.ts', import.meta.url), 'utf8');
	expect(translated('lib/core/catalogGroups.ts', source, 'i18n')).toBeNull();
});
