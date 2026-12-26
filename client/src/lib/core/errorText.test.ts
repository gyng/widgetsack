import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { ERRORS, errorText } from './errorText';
import { setMessages } from './i18n';

afterEach(() => setMessages('en', {}));

it('says an error of the backend in the language of the app, with its values', () => {
	setMessages('de', {
		'invalid theme name': 'Ungültiger Name',
		'Windows could not open {0} (error {1})': 'Fehler {1} beim Öffnen von {0}',
		'update check failed: HTTP {0}': 'Status {0}',
		'update check failed: {0}': 'Fehlgeschlagen: {0}'
	});
	expect(errorText('invalid theme name')).toBe('Ungültiger Name');
	expect(errorText(new Error('invalid theme name'))).toBe('Ungültiger Name');
	expect(errorText('Windows could not open C:\\a (b).txt (error 5)')).toBe(
		'Fehler 5 beim Öffnen von C:\\a (b).txt'
	);
	expect(errorText('update check failed: HTTP 500')).toBe('Status 500');
	expect(errorText('update check failed: no\nnetwork')).toBe('Fehlgeschlagen: no\nnetwork');
});

it('leaves any other error as it is', () => {
	expect(errorText('os error 2')).toBe('os error 2');
	expect(errorText('also invalid theme name')).toBe('also invalid theme name');
	expect(errorText(null)).toBe('null');
});

it('knows the texts exactly as the backend writes them', () => {
	const root = new URL('../../../../', import.meta.url);
	const open = (text: string) => text.replace(/\{[^{}"\n]*\}/g, '{}');
	const source = ['widgetsack/src', 'crates/core/src', 'crates/telemetry/src']
		.flatMap((folder) =>
			readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' })
				.filter((file) => file.endsWith('.rs'))
				.map((file) => new URL(`${folder}/${file.replaceAll('\\', '/')}`, root))
		)
		.map((file) =>
			readFileSync(file, 'utf8')
				.replace(/\\\r?\n\s*/g, '')
				.replaceAll('\\"', '"')
		)
		.join('\n');
	const written = open(source);
	expect(ERRORS.filter((text) => !written.includes(`"${open(text)}"`))).toEqual([]);
});
