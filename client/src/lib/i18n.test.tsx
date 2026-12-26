import { render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { language, type Language, LANGUAGES, setMessages, t } from './core/i18n';
import * as i18n from './i18n';

const { chooseLanguage, chosenLanguage, followLanguage, startLanguage, tx } = i18n;

beforeEach(() => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']));
afterEach(() => {
	localStorage.clear();
	setMessages('en', {});
	vi.restoreAllMocks();
});

it('starts in the language of the system until one is chosen', async () => {
	await startLanguage();
	expect([language(), document.documentElement.lang]).toEqual(['en', 'en']);
	chooseLanguage('ja');
	expect(chosenLanguage()).toBe('ja');
	await startLanguage();
	expect([language(), document.documentElement.lang]).toEqual(['ja', 'ja']);
	chooseLanguage(null);
	expect(chosenLanguage()).toBeNull();
	await startLanguage();
	expect([language(), document.documentElement.lang]).toEqual(['en', 'en']);
});

it('has the texts of every language', async () => {
	const said = [];
	for (const tag of Object.keys(LANGUAGES) as Language[]) {
		chooseLanguage(tag);
		await startLanguage();
		said.push(t('Settings'));
	}
	expect(new Set(said).size).toBe(said.length);
});

it('loads again when another window chose another language', () => {
	const reload = vi.fn();
	vi.stubGlobal('location', { reload });
	followLanguage();
	const changed = (key: string) => dispatchEvent(new StorageEvent('storage', { key }));
	chooseLanguage('fr');
	changed('something.else');
	expect(reload).not.toHaveBeenCalled();
	changed('widgetsack.language');
	expect(reload).toHaveBeenCalledOnce();
	chooseLanguage(null);
	changed('widgetsack.language');
	expect(reload).toHaveBeenCalledOnce();
	vi.unstubAllGlobals();
});

it('puts elements where the language has them', () => {
	setMessages('de', { 'Press {0} to add {1}.': 'Für {1} drücke {0}.' });
	const { container } = render(<p>{tx('Press {0} to add {1}.', <kbd>A</kbd>, 'eine Uhr')}</p>);
	expect(container.innerHTML).toBe('<p>Für eine Uhr drücke <kbd>A</kbd>.</p>');
});

it('makes plain text of plain values, as React shows them', () => {
	expect(tx('{0} of {1}{2}{3}', 1, 2, false, null)).toBe('1 of 2');
	expect(tx('{0}', undefined)).toBe('');
});
