// The layout a window holds, as the pure editor reducer keeps it. Passive overlays use only this; the
// edits on it (useEditorModel) load with an editor.
import { useReducer } from 'react';
import { editorReducer, initialEditorState, type Action } from '../../core/editorReducer';
import { emptyRoot, type Leaf } from '../../core/layoutTree';
import type { EditorState } from './types';

/** `seedFloating` is what shows until a layout loads. Only the first one counts. */
export function useEditorState(
	studio: boolean,
	seedFloating: Leaf[]
): [EditorState, React.Dispatch<Action>] {
	return useReducer(editorReducer, undefined, () =>
		initialEditorState(studio, { root: emptyRoot(), floating: seedFloating })
	);
}
