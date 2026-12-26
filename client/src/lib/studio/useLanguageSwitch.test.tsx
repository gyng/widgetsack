import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setMessages } from '../core/i18n';
import { chooseLanguage, chosenLanguage } from '../i18n';
import LanguageMenu from './LanguageMenu';
import { useLanguageSwitch } from './useLanguageSwitch';

const reloadWindow = vi.hoisted(() => vi.fn());
vi.mock('../i18n', async (original) => ({ ...(await original<object>()), reloadWindow }));

beforeEach(() => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']));
afterEach(() => {
	localStorage.clear();
	setMessages('en', {});
	reloadWindow.mockClear();
	vi.restoreAllMocks();
});

function Menu(session: Parameters<typeof useLanguageSwitch>[0]) {
	return <LanguageMenu onChoose={useLanguageSwitch(session)} />;
}
const choose = async (name: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: 'Language' }));
	fireEvent.click(await screen.findByRole('option', { name }));
};

it('changes at once when nothing is unsaved', async () => {
	const prepareClose = vi.fn(async () => true);
	render(<Menu dirty={false} prepareClose={prepareClose} />);
	await choose('日本語');
	await vi.waitFor(() => expect(reloadWindow).toHaveBeenCalledOnce());
	expect(chosenLanguage()).toBe('ja');
});

it('keeps the language when the user or a failed save says no', async () => {
	const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
	const prepareClose = vi.fn(async () => false);
	render(<Menu dirty prepareClose={prepareClose} />);
	await choose('Deutsch');
	expect(confirm).toHaveBeenCalledOnce();
	expect(prepareClose).not.toHaveBeenCalled();
	confirm.mockReturnValue(true);
	await choose('Deutsch');
	await vi.waitFor(() => expect(prepareClose).toHaveBeenCalledOnce());
	expect(chosenLanguage()).toBeNull();
	expect(reloadWindow).not.toHaveBeenCalled();
});

it('follows the system again when its language is picked', async () => {
	chooseLanguage('de');
	setMessages('de', {});
	render(<Menu dirty={false} prepareClose={vi.fn(async () => true)} />);
	await choose('English');
	await vi.waitFor(() => expect(reloadWindow).toHaveBeenCalledOnce());
	expect(chosenLanguage()).toBeNull();
});

it('only notes a choice that is the language already', async () => {
	chooseLanguage('en');
	const { result } = renderHook(() => useLanguageSwitch({ dirty: true, prepareClose: vi.fn() }));
	await result.current(null);
	expect(chosenLanguage()).toBeNull();
	expect(reloadWindow).not.toHaveBeenCalled();
});
