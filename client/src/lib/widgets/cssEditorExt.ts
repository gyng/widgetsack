// CodeMirror 6 extension bundle for the studio CSS editors: dark highlight theme matching the
// inspector, the CSS language (which brings property/value autocomplete), our `--np-*` theme-token
// + `data-part` completion sources, bracket matching/closing, and the fragment linter
// (cssEditorLint). Kept apart from the React wrapper so the wiring is one focused module.
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
	bracketMatching,
	HighlightStyle,
	indentOnInput,
	syntaxHighlighting
} from '@codemirror/language';
import {
	autocompletion,
	closeBrackets,
	closeBracketsKeymap,
	completionKeymap,
	type Completion,
	type CompletionContext,
	type CompletionResult
} from '@codemirror/autocomplete';
import { linter, lintKeymap } from '@codemirror/lint';
import { css, cssLanguage } from '@codemirror/lang-css';
import { tags as t } from '@lezer/highlight';
import type { Extension } from '@codemirror/state';
import { CSS_PART_HINTS, tokenCompletions } from '../core/cssComplete';
import { cssDiagnostics } from './cssEditorLint';

// Few colours, all from the Studio theme, so the editor is readable on light and dark ones alike.
const highlightStyle = HighlightStyle.define([
	{ tag: t.comment, color: 'var(--ui-fg-dim)' },
	{ tag: [t.propertyName, t.className, t.tagName], color: 'var(--ui-fg)' },
	{ tag: [t.variableName, t.atom, t.keyword, t.operator], color: 'var(--ui-fg-muted)' },
	{ tag: t.string, color: 'var(--ui-success-fg)' },
	{ tag: [t.number, t.unit, t.color], color: 'var(--ui-warn-fg)' }
]);

const editorTheme = EditorView.theme({
	'&': {
		color: 'var(--ui-fg)',
		backgroundColor: 'transparent',
		border: '1px solid var(--ui-control-line)',
		borderRadius: '5px',
		fontSize: '12px'
	},
	'&.cm-focused': { outline: 'none', borderColor: 'var(--ui-accent-fg)' },
	'.cm-content': { fontFamily: 'var(--ui-font-mono)', caretColor: 'var(--ui-accent-fg)' },
	'.cm-scroller': { fontFamily: 'var(--ui-font-mono)', lineHeight: '18px' },
	'.cm-gutters': { display: 'none' },
	'.cm-placeholder': { color: 'var(--ui-fg-dim)' },
	'.cm-tooltip': {
		background: 'var(--ui-raised)',
		border: '1px solid var(--ui-border)',
		color: 'var(--ui-fg)'
	},
	'.cm-tooltip.cm-tooltip-autocomplete > ul': {
		fontFamily: 'var(--ui-font-mono)',
		fontSize: '12px'
	},
	'.cm-tooltip-autocomplete ul li[aria-selected]': {
		background: 'var(--ui-selected)',
		color: 'var(--ui-fg)'
	},
	'.cm-completionDetail': { color: 'var(--ui-fg-muted)', fontStyle: 'normal', marginLeft: '1em' },
	'.cm-diagnostic-error': { borderLeftColor: 'var(--ui-danger-fg)' },
	'.cm-diagnostic-warning': { borderLeftColor: 'var(--ui-warn-fg)' }
});

// `--np-*` theme tokens, offered when typing a custom property (e.g. inside `var(--np-…)`).
// Exported for testing — registered as a CSS language autocomplete source in cssExtensions.
export function tokenCompletionSource(context: CompletionContext): CompletionResult | null {
	const m = context.matchBefore(/--[\w-]*/);
	if (!m && !context.explicit) return null;
	const options: Completion[] = tokenCompletions().map((tok) => ({
		label: tok.label,
		type: 'variable',
		detail: tok.detail
	}));
	return { from: m ? m.from : context.pos, options, validFor: /^[-\w]*$/ };
}

// Structural hooks, offered while authoring a `[data-part="…"]` selector. Exported for testing.
export function partCompletionSource(context: CompletionContext): CompletionResult | null {
	const m = context.matchBefore(/\[data-part="[\w-]*/);
	if (!m) return null;
	const options: Completion[] = CSS_PART_HINTS.map((p) => ({
		label: p,
		type: 'constant',
		apply: `${p}"]`
	}));
	return { from: m.from + '[data-part="'.length, options, validFor: /^[\w-]*$/ };
}

const cssLinter = linter((view) =>
	cssDiagnostics(view.state.doc.toString()).map((d) => ({
		from: d.from,
		to: d.to,
		severity: d.severity,
		message: d.message
	}))
);

/** The full extension list for a CSS editor instance (one `placeholder` per field). */
export const cssExtensions = (placeholder = ''): Extension[] => [
	css(),
	cssLanguage.data.of({ autocomplete: tokenCompletionSource }),
	cssLanguage.data.of({ autocomplete: partCompletionSource }),
	cssLinter,
	...editorExtensions(placeholder)
];

/** What every code editor in Studio has, whatever its language. */
export function editorExtensions(placeholder: string): Extension[] {
	return [
		history(),
		bracketMatching(),
		closeBrackets(),
		indentOnInput(),
		autocompletion(),
		syntaxHighlighting(highlightStyle),
		editorTheme,
		cmPlaceholder(placeholder),
		EditorView.lineWrapping,
		keymap.of([
			...closeBracketsKeymap,
			...defaultKeymap,
			...historyKeymap,
			...completionKeymap,
			...lintKeymap,
			indentWithTab
		])
	];
}
