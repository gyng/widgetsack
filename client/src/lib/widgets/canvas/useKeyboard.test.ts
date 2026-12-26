import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { registerControl } from '../../core/controls';
import { useKeyboard, type KeyboardDeps } from './useKeyboard';

// Mutable context the deps read, so a test can flip dirty/hasSelection/menuOpen between keystrokes.
const state = { dirty: false, hasSelection: false, menuOpen: false, previewing: false };

const handlers = {
	'studio.closeMenu': vi.fn(),
	'global.toggleEdit': vi.fn(),
	'studio.save': vi.fn(),
	'studio.undo': vi.fn(),
	'studio.redo': vi.fn(),
	'studio.delete': vi.fn()
};
const nudge = vi.fn();
const gotoSection = vi.fn();

const deps: KeyboardDeps = {
	studio: true,
	ctx: () => ({
		studio: true,
		editMode: true,
		menuOpen: state.menuOpen,
		dirty: state.dirty,
		hasSelection: state.hasSelection,
		previewing: state.previewing
	}),
	overrides: () => ({}),
	handlers,
	nudge,
	gotoSection
};

function press(init: KeyboardEventInit, target?: EventTarget) {
	act(() => {
		(target ?? window).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
	});
}

beforeEach(() => {
	state.dirty = false;
	state.hasSelection = false;
	state.menuOpen = false;
	state.previewing = false;
	Object.values(handlers).forEach((h) => h.mockClear());
	nudge.mockClear();
	gotoSection.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe('useKeyboard registry dispatch', () => {
	it('leaves the selection alone away from the stage, and keys another control used', () => {
		state.hasSelection = true;
		const away: KeyboardDeps = { ...deps, ctx: () => ({ ...deps.ctx(), offStage: true }) };
		const { rerender } = renderHook((props: KeyboardDeps) => useKeyboard(props), {
			initialProps: away
		});
		for (const key of ['Delete', 'Backspace', 'ArrowDown', 'Escape']) press({ key });
		press({ key: 'd', ctrlKey: true });
		expect(nudge).not.toHaveBeenCalled();
		rerender(deps);
		const used = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
		used.preventDefault();
		window.dispatchEvent(used);
		expect(nudge).not.toHaveBeenCalled();
		Object.values(handlers).forEach((h) => expect(h).not.toHaveBeenCalled());
		press({ key: 'ArrowDown' });
		expect(nudge).toHaveBeenCalledOnce();
	});

	it('does nothing behind a dialog, and keeps the webview from saving the page', () => {
		state.dirty = true;
		renderHook(() => useKeyboard(deps));
		const dialog = document.createElement('div');
		dialog.setAttribute('aria-modal', 'true');
		document.body.append(dialog);
		const save = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
		window.dispatchEvent(save);
		expect(save.defaultPrevented).toBe(true);
		for (const key of ['z', 'y']) press({ key, ctrlKey: true });
		press({ key: 'S', metaKey: true });
		press({ key: 'x' });
		Object.values(handlers).forEach((h) => expect(h).not.toHaveBeenCalled());
		dialog.remove();
		press({ key: 'z', ctrlKey: true });
		expect(handlers['studio.undo']).toHaveBeenCalledOnce();
	});

	it('Ctrl+S saves only when dirty', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: 's', code: 'KeyS', ctrlKey: true });
		expect(handlers['studio.save']).not.toHaveBeenCalled();
		state.dirty = true;
		press({ key: 's', code: 'KeyS', ctrlKey: true });
		expect(handlers['studio.save']).toHaveBeenCalledTimes(1);
	});

	it('routes undo / redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: 'z', code: 'KeyZ', ctrlKey: true });
		press({ key: 'y', code: 'KeyY', ctrlKey: true });
		press({ key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
		expect(handlers['studio.undo']).toHaveBeenCalledTimes(1);
		expect(handlers['studio.redo']).toHaveBeenCalledTimes(2);
	});

	it('Delete removes only with a selection', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: 'Delete', code: 'Delete' });
		expect(handlers['studio.delete']).not.toHaveBeenCalled();
		state.hasSelection = true;
		press({ key: 'Delete', code: 'Delete' });
		press({ key: 'Backspace', code: 'Backspace' });
		expect(handlers['studio.delete']).toHaveBeenCalledTimes(2);
	});

	it('Escape closes the menu only when one is open', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: 'Escape', code: 'Escape' });
		expect(handlers['studio.closeMenu']).not.toHaveBeenCalled();
		state.menuOpen = true;
		press({ key: 'Escape', code: 'Escape' });
		expect(handlers['studio.closeMenu']).toHaveBeenCalledTimes(1);
	});

	it('Ctrl+E broadcasts toggle edit', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: 'e', code: 'KeyE', ctrlKey: true });
		expect(handlers['global.toggleEdit']).toHaveBeenCalledTimes(1);
	});

	it('a focused text field blocks editing keys but not command chords', () => {
		renderHook(() => useKeyboard(deps));
		state.hasSelection = true;
		state.dirty = true;
		const input = document.createElement('input');
		document.body.appendChild(input);
		press({ key: 'Delete', code: 'Delete' }, input);
		expect(handlers['studio.delete']).not.toHaveBeenCalled(); // editing key suppressed in input
		press({ key: 's', code: 'KeyS', ctrlKey: true }, input);
		expect(handlers['studio.save']).toHaveBeenCalledTimes(1); // command chord still fires
		input.remove();
	});

	it('a code editor (contenteditable) blocks editing keys like a text field', () => {
		renderHook(() => useKeyboard(deps));
		state.hasSelection = true;
		// CodeMirror types into a contenteditable line inside .cm-editor, not an <input>.
		const editor = document.createElement('div');
		editor.className = 'cm-editor';
		const content = document.createElement('div');
		content.setAttribute('contenteditable', 'true');
		const line = document.createElement('span');
		content.appendChild(line);
		editor.appendChild(content);
		document.body.appendChild(editor);
		press({ key: 'Backspace', code: 'Backspace' }, line);
		press({ key: 'Delete', code: 'Delete' }, content);
		expect(handlers['studio.delete']).not.toHaveBeenCalled();
		editor.remove();
	});

	it('arrows nudge by 1px, or the grid step with Shift; Space enters pan mode', () => {
		state.hasSelection = true;
		const { result } = renderHook(() => useKeyboard(deps));
		press({ key: 'ArrowLeft', code: 'ArrowLeft' });
		expect(nudge).toHaveBeenLastCalledWith(-1, 0);
		press({ key: 'ArrowDown', code: 'ArrowDown', shiftKey: true });
		expect(nudge).toHaveBeenLastCalledWith(0, 8);
		expect(result.current.spaceDown).toBe(false);
		press({ key: ' ', code: 'Space' });
		expect(result.current.spaceDown).toBe(true);
	});

	it('a nudge chord remapped to a non-arrow key matches but nudges nothing', () => {
		// A user remap can bind studio.nudge to any key; only the arrows have a NUDGE delta, so a
		// non-arrow hit resolves no delta and the nudge callback is never invoked.
		state.hasSelection = true;
		renderHook(() =>
			useKeyboard({
				...deps,
				overrides: () => ({ 'studio.nudge': { triggers: [{ type: 'key', key: 'j' }] } })
			})
		);
		press({ key: 'j', code: 'KeyJ' });
		expect(nudge).not.toHaveBeenCalled();
	});

	it('Ctrl+1..9 jumps to the matching section (0-based index; 9 = Settings)', () => {
		renderHook(() => useKeyboard(deps));
		press({ key: '1', code: 'Digit1', ctrlKey: true });
		expect(gotoSection).toHaveBeenLastCalledWith(0);
		press({ key: '8', code: 'Digit8', ctrlKey: true });
		expect(gotoSection).toHaveBeenLastCalledWith(7);
		press({ key: '9', code: 'Digit9', ctrlKey: true });
		expect(gotoSection).toHaveBeenLastCalledWith(8);
		expect(gotoSection).toHaveBeenCalledTimes(3);
	});

	it('a section chord with a digit outside 1..9 (remapped trigger) does not jump', () => {
		// The built-in triggers only bind Ctrl+1..9; a remap can still hit studio.section with an
		// out-of-range digit (or no digit at all) — the guard must skip gotoSection for those.
		renderHook(() =>
			useKeyboard({
				...deps,
				overrides: () => ({
					'studio.section': {
						triggers: [
							{ type: 'key', key: '0', ctrl: true },
							{ type: 'key', key: 'x', ctrl: true }
						]
					}
				})
			})
		);
		press({ key: '0', code: 'Digit0', ctrlKey: true }); // an integer, but < 1
		press({ key: 'x', code: 'KeyX', ctrlKey: true }); // not a number at all
		expect(gotoSection).not.toHaveBeenCalled();
	});

	it('a section chord with no gotoSection handler is a harmless no-op', () => {
		// The section digit is in range but the Canvas didn't supply gotoSection (optional dep).
		const { unmount } = renderHook(() => useKeyboard({ ...deps, gotoSection: undefined }));
		expect(() => press({ key: '3', code: 'Digit3', ctrlKey: true })).not.toThrow();
		expect(gotoSection).not.toHaveBeenCalled();
		unmount();
	});

	it('Space pan mode is released when the window loses focus (the keyup never arrives)', () => {
		const { result } = renderHook(() => useKeyboard(deps));
		act(() => window.dispatchEvent(new Event('blur')));
		expect(result.current.spaceDown).toBe(false); // a blur with Space up is a no-op
		press({ key: ' ', code: 'Space' });
		expect(result.current.spaceDown).toBe(true);
		act(() => window.dispatchEvent(new Event('blur')));
		expect(result.current.spaceDown).toBe(false);
		expect(result.current.spaceDownRef.current).toBe(false);
	});

	it('Space pan mode is released on keyup', () => {
		const { result } = renderHook(() => useKeyboard(deps));
		press({ key: ' ', code: 'Space' });
		expect(result.current.spaceDown).toBe(true);
		act(() => {
			window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
		});
		expect(result.current.spaceDown).toBe(false);
		// A non-Space keyup is ignored (the guard's false branch).
		act(() => {
			window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
		});
		expect(result.current.spaceDown).toBe(false);
	});

	it('runs in the overlay (widget scope) when studio is false', () => {
		// studio:false → ctx.scope === 'widget'; the global toggle-edit chord still dispatches there.
		const overlayDeps: KeyboardDeps = {
			...deps,
			studio: false,
			ctx: () => ({
				studio: false,
				editMode: true,
				menuOpen: false,
				dirty: false,
				hasSelection: false,
				previewing: false
			})
		};
		const { unmount } = renderHook(() => useKeyboard(overlayDeps));
		press({ key: 'e', code: 'KeyE', ctrlKey: true });
		expect(handlers['global.toggleEdit']).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('honors preventDefault: false on a matched control (the browser default is kept)', () => {
		// No built-in sets preventDefault: false — register a synthetic control to drive the skip arm.
		registerControl({
			id: 'test.noPrevent',
			scope: 'studio',
			group: 'edit',
			label: 'test control',
			triggers: [{ type: 'key', key: 'f9' }],
			preventDefault: false
		});
		const fired = vi.fn();
		renderHook(() => useKeyboard({ ...deps, handlers: { ...handlers, 'test.noPrevent': fired } }));
		const event = new KeyboardEvent('keydown', {
			key: 'F9',
			code: 'F9',
			bubbles: true,
			cancelable: true
		});
		act(() => {
			window.dispatchEvent(event);
		});
		expect(fired).toHaveBeenCalledTimes(1); // the control matched and ran…
		expect(event.defaultPrevented).toBe(false); // …without suppressing the default
	});

	it('does not steal Space pan-mode from a focused button', () => {
		const { result } = renderHook(() => useKeyboard(deps));
		const button = document.createElement('button');
		document.body.appendChild(button);
		press({ key: ' ', code: 'Space' }, button);
		expect(result.current.spaceDown).toBe(false); // button keeps its own Space (activate)
		button.remove();
	});
});
