import { afterEach, expect, it, vi } from 'vitest';

const on = async (mac: boolean) => {
	vi.resetModules();
	vi.doMock('../../keyNames', () => ({ onMac: mac }));
	return import('./settingsPages');
};
afterEach(() => vi.doUnmock('../../keyNames'));

it('calls the menu bar what the system calls it', async () => {
	expect((await on(true)).settingsTitle('menubar')).toBe('Menu bar');
	expect((await on(false)).settingsTitle('menubar')).toBe('Tray');
});
