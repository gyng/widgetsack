import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { textsOf } from '../scripts/textPlugin.mjs';

const root = dirname(fileURLToPath(import.meta.url));

/** The modules that `file` loads at once, itself included. */
function loadedWith(file: string, found = new Set<string>()): Set<string> {
	if (found.has(file)) return found;
	found.add(file);
	const source = readFileSync(file, 'utf8');
	for (const [, from] of source.matchAll(
		/^(?:import|export)\s(?!type\b)(?:[^;'"]*?\sfrom\s)?['"](\.[^'"]+)['"]/gm
	)) {
		const path = resolve(dirname(file), from!);
		const next = [`${path}.ts`, `${path}.tsx`].find((name) => existsSync(name));
		if (next) loadedWith(next, found);
	}
	return found;
}

// A text at the top of a module is made when that loads, so before the language is known it stays English.
it('loads nothing with texts of its own before the language', () => {
	const withTexts = [...loadedWith(resolve(root, 'main.tsx'))]
		.map((file) => relative(root, file).replaceAll('\\', '/'))
		.filter((file) => textsOf(file, readFileSync(resolve(root, file), 'utf8')).texts.length > 0);
	// These are made when they are asked for.
	expect(withTexts.sort()).toEqual(['lib/core/i18n.ts', 'lib/trayWords.ts']);
});
