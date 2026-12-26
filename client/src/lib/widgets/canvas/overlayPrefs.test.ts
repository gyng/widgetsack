import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
	hidesInFullscreen,
	OVERLAY_PREF_DEFAULTS,
	readOverlayPrefs,
	useOverlayPrefs,
	writeOverlayPrefs
} from './overlayPrefs';

describe('overlayPrefs', () => {
	beforeEach(() => localStorage.clear());

	it('defaults to respecting the work area, a below-windows (bottom) layer, no debug windowed mode, and developer mode off', () => {
		expect(readOverlayPrefs()).toEqual({
			respectWorkArea: true,
			overlayLayer: 'bottom',
			debugWindowed: false,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
		expect(OVERLAY_PREF_DEFAULTS).toEqual({
			respectWorkArea: true,
			overlayLayer: 'bottom',
			debugWindowed: false,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});

	it('round-trips written values', () => {
		writeOverlayPrefs({
			respectWorkArea: false,
			overlayLayer: 'wallpaper',
			debugWindowed: true,
			developerMode: true,
			gpuFps: 30,
			gpuScale: 0.75
		});
		expect(readOverlayPrefs()).toEqual({
			respectWorkArea: false,
			overlayLayer: 'wallpaper',
			debugWindowed: true,
			developerMode: true,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});

	it('falls back to defaults on malformed storage', () => {
		localStorage.setItem('widgetsack.overlay.prefs', '{not json');
		expect(readOverlayPrefs()).toEqual({
			respectWorkArea: true,
			overlayLayer: 'bottom',
			debugWindowed: false,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});

	it('merges defaults for missing keys (old prefs without overlayLayer/debugWindowed/developerMode)', () => {
		localStorage.setItem('widgetsack.overlay.prefs', JSON.stringify({ respectWorkArea: false }));
		expect(readOverlayPrefs()).toEqual({
			respectWorkArea: false,
			overlayLayer: 'bottom',
			debugWindowed: false,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});
});

describe('GPU limits', () => {
	it('keeps the listed choices and ignores junk', () => {
		localStorage.setItem('widgetsack.overlay.prefs', JSON.stringify({ gpuFps: 15, gpuScale: 0.5 }));
		expect(readOverlayPrefs()).toMatchObject({ gpuFps: 15, gpuScale: 0.5 });
		localStorage.setItem(
			'widgetsack.overlay.prefs',
			JSON.stringify({ gpuFps: 'fast', gpuScale: -4 })
		);
		expect(readOverlayPrefs()).toMatchObject({ gpuFps: 30, gpuScale: 0.75 });
	});
});

describe('useOverlayPrefs', () => {
	beforeEach(() => localStorage.clear());

	it('seeds from storage and patches persist + re-render', () => {
		const { result } = renderHook(() => useOverlayPrefs());
		expect(result.current[0]).toEqual(OVERLAY_PREF_DEFAULTS);

		act(() => result.current[1]({ overlayLayer: 'top' }));
		expect(result.current[0].overlayLayer).toBe('top');
		// Other keys untouched and the patch was written to storage.
		expect(result.current[0].respectWorkArea).toBe(true);
		expect(readOverlayPrefs().overlayLayer).toBe('top');
	});

	it('a patch merges over the latest persisted value, not stale state', () => {
		const { result } = renderHook(() => useOverlayPrefs());
		// Another window writes directly to storage between renders.
		writeOverlayPrefs({
			respectWorkArea: false,
			overlayLayer: 'wallpaper',
			debugWindowed: true,
			developerMode: true,
			gpuFps: 30,
			gpuScale: 0.75
		});
		act(() => result.current[1]({ debugWindowed: false }));
		expect(result.current[0]).toEqual({
			respectWorkArea: false,
			overlayLayer: 'wallpaper',
			debugWindowed: false,
			developerMode: true,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});

	it('reacts to a storage event for the prefs key from another window', () => {
		const { result } = renderHook(() => useOverlayPrefs());
		writeOverlayPrefs({
			respectWorkArea: false,
			overlayLayer: 'top',
			debugWindowed: true,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: 'widgetsack.overlay.prefs' }));
		});
		expect(result.current[0]).toEqual({
			respectWorkArea: false,
			overlayLayer: 'top',
			debugWindowed: true,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
	});

	it('ignores storage events for other keys', () => {
		const { result } = renderHook(() => useOverlayPrefs());
		writeOverlayPrefs({
			respectWorkArea: false,
			overlayLayer: 'top',
			debugWindowed: true,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: 'some.other.key' }));
		});
		// Unchanged — the hook didn't re-read for an unrelated key.
		expect(result.current[0]).toEqual(OVERLAY_PREF_DEFAULTS);
	});

	it('detaches the storage listener on unmount', () => {
		const { result, unmount } = renderHook(() => useOverlayPrefs());
		unmount();
		writeOverlayPrefs({
			respectWorkArea: false,
			overlayLayer: 'top',
			debugWindowed: true,
			developerMode: false,
			gpuFps: 30,
			gpuScale: 0.75
		});
		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: 'widgetsack.overlay.prefs' }));
		});
		// No throw / no update after unmount; the captured snapshot is still the default.
		expect(result.current[0]).toEqual(OVERLAY_PREF_DEFAULTS);
	});
});

describe('hidesInFullscreen', () => {
	it('keeps only widgets that are on top, unless told otherwise', () => {
		expect(hidesInFullscreen({ overlayLayer: 'desktop' })).toBe(true);
		expect(hidesInFullscreen({ overlayLayer: 'top' })).toBe(false);
		expect(hidesInFullscreen({ overlayLayer: 'top', hideInFullscreen: true })).toBe(true);
		expect(hidesInFullscreen({ overlayLayer: 'desktop', hideInFullscreen: false })).toBe(false);
	});
});
