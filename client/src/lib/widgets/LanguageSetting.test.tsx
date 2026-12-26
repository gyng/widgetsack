import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import LanguageSetting from './LanguageSetting';
import { chosenLanguage } from '../i18n';

const reloadWindow = vi.hoisted(() => vi.fn());
vi.mock('../i18n', async (original) => ({ ...(await original<object>()), reloadWindow }));

beforeEach(() => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']));
afterEach(() => {
	localStorage.clear();
	vi.restoreAllMocks();
});

const choose = async (name: string | RegExp) => {
	fireEvent.click(screen.getByRole('combobox', { name: 'Language' }));
	fireEvent.click(await screen.findByRole('option', { name }));
};

it('saves the language, and loads Studio again only when told', async () => {
	render(<LanguageSetting />);
	expect(screen.queryByRole('button', { name: 'Load Studio again' })).toBeNull();
	await choose('Deutsch');
	expect(chosenLanguage()).toBe('de');
	expect(reloadWindow).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('button', { name: 'Load Studio again' }));
	expect(reloadWindow).toHaveBeenCalledOnce();
	await choose('Same as the system (English)');
	expect(chosenLanguage()).toBeNull();
	expect(screen.queryByRole('button', { name: 'Load Studio again' })).toBeNull();
});
