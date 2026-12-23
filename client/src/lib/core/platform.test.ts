import { describe, expect, it } from 'vitest';
import { isMacWebview, MAC_UNSUPPORTED_WIDGETS, desktopWords } from './platform';
import { getMeta } from './widget';

describe('isMacWebview', () => {
	it('recognises the macOS app only', () => {
		const mac =
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
		expect(isMacWebview(mac)).toBe(true);
		expect(isMacWebview(`${mac} Chrome/140.0.0.0 Safari/537.36`)).toBe(false);
		expect(
			isMacWebview('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Edg/140.0.0.0')
		).toBe(false);
	});
});

describe('MAC_UNSUPPORTED_WIDGETS', () => {
	it('names real widget types', () => {
		const unknown = [...MAC_UNSUPPORTED_WIDGETS].filter((t) => !getMeta(t));
		expect(unknown).toEqual([]);
	});
});

it('names the desktop the way each system does', () => {
	const mac = desktopWords(true);
	expect(JSON.stringify(mac)).not.toMatch(/taskbar|tray|Windows/);
	expect(Object.keys(mac.layers)).toEqual(Object.keys(desktopWords(false).layers));
});
