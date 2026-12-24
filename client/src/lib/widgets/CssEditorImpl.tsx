// The CodeMirror-backed CSS editor implementation. Loaded lazily by CssEditor.tsx so CodeMirror
// ships as its own chunk (overlay windows, which never edit CSS, don't pay for it) — mirroring how
// the spectrum WASM FFT and the QuickJS formula engine are split out. A thin React wrapper around a
// CodeMirror EditorView: highlighting, autocomplete (CSS props/values + our `--np-*` tokens +
// data-part hooks) and fragment linting all come from cssEditorExt. The view is created once;
// external `value` changes resync the doc only while the editor is NOT focused, so it works both
// controlled (theme: value+onChange) and commit-on-blur (inspector: value+onBlur, remounted via
// React `key` on selection change). A commit-on-blur editor that unmounts with an uncommitted edit
// (the selection moved on pointerdown, before any blur) commits it through the handler of its last
// render, which is bound to the item that was being edited.
import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { EffectError } from '../core/effect';
import { cssExtensions } from './cssEditorExt';
import { glslExtensions, showErrors } from './glslEditorExt';
import './CssEditor.css';

export type CssEditorProps = {
	value: string;
	onChange?: (value: string) => void;
	onBlur?: (value: string) => void;
	placeholder?: string;
	ariaLabel?: string;
	className?: string;
	/** Edit an effect instead: GLSL, with the compiler's errors shown at their lines. */
	glsl?: { errors: EffectError[] };
};

export default function CssEditorImpl({
	value,
	onChange,
	onBlur,
	placeholder,
	ariaLabel,
	className,
	glsl
}: CssEditorProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const viewRef = useRef<EditorView | null>(null);
	// Latest callbacks, so the once-created view always calls the current handlers (no stale closures).
	// Committed after render (not during it); the view only ever reads them inside CM callbacks, later.
	const cbRef = useRef({ onChange, onBlur });
	useEffect(() => {
		cbRef.current = { onChange, onBlur };
	});
	// The document as last committed (blur) or synced from `value`; a different doc at unmount is
	// an uncommitted edit.
	const committedRef = useRef(value);

	useEffect(() => {
		// React attaches the host ref before running effects.
		const host = hostRef.current!;
		const view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: value,
				extensions: [
					...(glsl ? glslExtensions(placeholder ?? '') : cssExtensions(placeholder)),
					EditorView.updateListener.of((u) => {
						/* v8 ignore else -- CodeMirror does not notify this listener for unchanged documents. */
						if (u.docChanged) cbRef.current.onChange?.(u.state.doc.toString());
					}),
					EditorView.domEventHandlers({
						blur: (_e, v) => {
							// Unchanged: another commit would only add an empty undo step.
							const doc = v.state.doc.toString();
							if (doc !== committedRef.current) {
								committedRef.current = doc;
								cbRef.current.onBlur?.(doc);
							}
							return false;
						}
					}),
					EditorView.contentAttributes.of({ 'aria-label': ariaLabel ?? 'CSS editor' })
				]
			})
		});
		viewRef.current = view;
		return () => {
			const doc = view.state.doc.toString();
			/* v8 ignore else -- covered by "destroys the view on unmount"; the count is lost when v8
			   merges this file's coverage across the many test files that mount it. */
			if (doc !== committedRef.current) cbRef.current.onBlur?.(doc);
			view.destroy();
			viewRef.current = null;
		};
		// Created once; placeholder/ariaLabel are static per usage. External value sync is handled below.
		// oxlint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// Reflect external value changes (theme draft seeding, programmatic resets) — but never while the
	// user is typing, which would clobber the cursor/selection.
	useEffect(() => {
		// The mount effect above creates the view before this later effect runs.
		const view = viewRef.current!;
		const current = view.state.doc.toString();
		/* v8 ignore else -- unchanged/focused behavior is asserted, but V8 cannot map the implicit arm. */
		if (value !== current && !view.hasFocus) {
			committedRef.current = value;
			view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
		}
	}, [value]);

	const errors = glsl?.errors;
	useEffect(() => {
		if (errors) showErrors(viewRef.current!, errors);
	}, [errors]);

	return <div ref={hostRef} className={['css-editor', className].filter(Boolean).join(' ')} />;
}
