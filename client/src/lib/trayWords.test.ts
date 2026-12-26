import { afterEach, expect, it, vi } from 'vitest';
import { setMessages } from './core/i18n';
import { sendTrayWords } from './trayWords';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
afterEach(() => setMessages('en', {}));

it("sends the tray's texts by their English", async () => {
	setMessages('de', { Quit: 'Beenden' });
	await sendTrayWords();
	expect(invoke).toHaveBeenCalledWith('set_tray_words', {
		words: expect.objectContaining({ Quit: 'Beenden', 'Open studio': 'Open studio' })
	});
});
