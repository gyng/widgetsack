import { beforeEach, expect, it } from 'vitest';
import { readOverlayPrefs, writeOverlayPrefs } from './overlayPrefs';
import { firstWidgets, noteInstall, usedEarlier } from './install';

beforeEach(() => localStorage.clear());

it('a new install starts with the starter widgets, also once its own stores are there', () => {
	noteInstall();
	localStorage.setItem('_mediaStore', '{}');
	noteInstall();
	expect(usedEarlier()).toBe(false);
	expect(firstWidgets().map((l) => l.id)).not.toContain('earlier-button');
});

it('an update keeps showing the widgets there were', () => {
	localStorage.setItem('_mediaStore', '{}');
	noteInstall();
	expect(usedEarlier()).toBe(true);
	expect(firstWidgets().map((l) => l.id)).toContain('earlier-button');
});

it('puts the widgets of a new install on the desktop, and leaves the layer of any other alone', () => {
	noteInstall();
	expect(readOverlayPrefs().overlayLayer).toBe('desktop');

	localStorage.clear();
	localStorage.setItem('_mediaStore', '{}');
	noteInstall();
	expect(readOverlayPrefs().overlayLayer).toBe('bottom');

	// Noted by an earlier version, which had the other default.
	localStorage.clear();
	localStorage.setItem('widgetsack.install', 'new');
	noteInstall();
	expect(readOverlayPrefs().overlayLayer).toBe('bottom');

	localStorage.clear();
	writeOverlayPrefs({ ...readOverlayPrefs(), overlayLayer: 'top' });
	noteInstall();
	expect(readOverlayPrefs().overlayLayer).toBe('top');
});
