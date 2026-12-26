import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import LanguageSetting from './LanguageSetting';
import { chooseLanguage } from '../i18n';

beforeEach(() => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']));
afterEach(() => {
	localStorage.clear();
	vi.restoreAllMocks();
});

const choose = async (name: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: 'Language' }));
	fireEvent.click(await screen.findByRole('option', { name }));
};

it('shows what was chosen, also when a change was turned down', async () => {
	const onChoose = vi.fn(async (next) => {
		if (next !== 'fr') chooseLanguage(next);
	});
	render(<LanguageSetting onChoose={onChoose} />);
	await choose('Deutsch');
	expect(await screen.findByTitle('Deutsch')).toBeVisible();
	await choose('Français');
	expect(onChoose).toHaveBeenLastCalledWith('fr');
	expect(await screen.findByTitle('Deutsch')).toBeVisible();
	await choose('Same as the system (English)');
	expect(onChoose).toHaveBeenLastCalledWith(null);
	expect(await screen.findByTitle('Same as the system (English)')).toBeVisible();
});
