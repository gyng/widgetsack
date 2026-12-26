import { afterEach, expect, it, vi } from 'vitest';
import { dateTag, isLanguage, language, languageFor, setMessages, t } from './i18n';

afterEach(() => setMessages('en', {}));

it('picks the first language of the user that there is', () => {
	const cases: [string[], string][] = [
		[['de-AT', 'en'], 'de'],
		[['nl', 'fr-CA'], 'fr'],
		[['pt-PT'], 'pt-BR'],
		[['zh-SG'], 'zh-CN'],
		[['zh-CN'], 'zh-CN'],
		// Traditional characters are another script, not an accent.
		[['zh-TW', 'ja'], 'ja'],
		[['nl'], 'en'],
		[[], 'en']
	];
	for (const [wanted, found] of cases) expect(languageFor(wanted), String(wanted)).toBe(found);
	expect([isLanguage('ko'), isLanguage('toString'), isLanguage(null)]).toEqual([
		true,
		false,
		false
	]);
});

it('says a text in the language, and in English what it lacks', () => {
	setMessages('de', { 'Remove {0} from {1}': '{0} aus {1} entfernen' });
	expect(language()).toBe('de');
	expect(t('Remove {0} from {1}', 'Uhr', 'Zone')).toBe('Uhr aus Zone entfernen');
	expect(t('Add {0}', 'Uhr')).toBe('Add Uhr');
	expect(t('toString')).toBe('toString');
});

it('keeps braces that are not its own, and shows a missing value as nothing', () => {
	expect(t('CPU {round(cpu.total)} {1}', 'a')).toBe('CPU {round(cpu.total)} {1}');
	expect(t('{0} widget{1}', 1, '')).toBe('1 widget');
	expect(t('{0}!', undefined)).toBe('!');
});

it('chooses the form that the number takes', () => {
	setMessages('ru', {
		'{0} widget{1}': {
			one: '{0} виджет',
			few: '{0} виджета',
			many: '{0} виджетов',
			other: '{0} виджета'
		},
		broken: {}
	});
	expect([1, 2, 5, 21].map((n) => t('{0} widget{1}', n, 's'))).toEqual([
		'1 виджет',
		'2 виджета',
		'5 виджетов',
		'21 виджет'
	]);
	// A list of forms without the one it needs.
	expect(t('broken', 1)).toBe('broken');
	setMessages('de', { '{0} widget{1}': { other: '{0} Widgets' } });
	expect(t('{0} widget{1}', 1, '')).toBe('1 Widgets');
});

it('has another word where English has one for two things', () => {
	setMessages('de', { Clear: 'Leeren', 'Clear ## weather': 'Klar' });
	expect([t('Clear'), t('Clear ## weather')]).toEqual(['Leeren', 'Klar']);
	setMessages('en', {});
	expect(t('Clear ## weather')).toBe('Clear');
});

it('writes dates as this computer does, unless the app speaks another language', () => {
	const system = new Intl.DateTimeFormat().resolvedOptions();
	const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
	spy.mockReturnValue({ ...system, locale: 'en-GB' });
	setMessages('de', {});
	expect(dateTag()).toBe('de');
	setMessages('en', {});
	expect(dateTag()).toBeUndefined();
	spy.mockRestore();
});
