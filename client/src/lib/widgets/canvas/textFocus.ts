const TYPING = 'textarea, [contenteditable=""], [contenteditable="true"], .cm-editor';
const PRESSED = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'submit']);

/** Whether the keyboard focus is where text is typed, so that something half-written may be there. */
export function focusInTextField(): boolean {
	const el = document.activeElement;
	if (el instanceof HTMLInputElement) return !PRESSED.has(el.type);
	return el instanceof Element && el.closest(TYPING) !== null;
}
