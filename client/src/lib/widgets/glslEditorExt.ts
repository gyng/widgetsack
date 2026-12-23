// The effect editor's language: enough GLSL to color comments, numbers and types and to complete the names
// an effect already has. Everything else is shared with the CSS editors.
import { completeFromList } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { EFFECT_NAMES, type EffectError } from '../core/effect';
import { editorExtensions } from './cssEditorExt';

const KEYWORDS =
	/^(?:void|bool|int|float|[iu]?vec[234]|mat[234]|const|in|out|inout|if|else|for|break|continue|return|struct|true|false)\b/;

const glsl = StreamLanguage.define({
	token(stream) {
		if (stream.match('//')) {
			stream.skipToEnd();
			return 'comment';
		}
		if (stream.match(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i)) return 'number';
		if (stream.match(KEYWORDS)) return 'keyword';
		if (!stream.match(/^\w+/)) stream.next();
		return null;
	},
	languageData: { commentTokens: { line: '//' } }
});

export const glslExtensions = (placeholder: string): Extension[] => [
	glsl,
	glsl.data.of({ autocomplete: completeFromList(EFFECT_NAMES) }),
	...editorExtensions(placeholder)
];

/** Underline the compiler's errors at their lines. */
export function showErrors(view: EditorView, errors: EffectError[]): void {
	const { doc } = view.state;
	const marks = errors.map(({ line, message }) => {
		const { from, to } = doc.line(Math.min(Math.max(line, 1), doc.lines));
		return { from, to, severity: 'error' as const, message };
	});
	view.dispatch(setDiagnostics(view.state, marks));
}
