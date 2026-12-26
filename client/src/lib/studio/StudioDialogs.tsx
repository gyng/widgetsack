// Dialogs over the whole Studio. Each loads when it is first opened, except the question before editing a
// widget that other layouts use.
import { lazy, Suspense } from 'react';
import type { Effect, EffectTrial } from '../core/effect';
import type { Rect } from '../core/layout';
import type { Solved } from '../core/solve';
import Dialog from './Dialog';
import { Action, Actions, Note } from './kit';
import SharedWidgetEditDialog from '../widgets/SharedWidgetEditDialog';
import { lookup } from '../widgets/canvas/editorOps';
import type { EditorState, MonitorOption } from '../widgets/canvas/types';
import type { useDefinitionUsage } from '../widgets/canvas/useDefinitionUsage';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import type { useLayoutSession } from '../widgets/canvas/useLayoutSession';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import type { Themes } from '../widgets/canvas/useThemes';
import { makeIndependentCopy } from '../widgets/canvas/widgetReuse';

const ArrangeSelectionDialog = lazy(() => import('../widgets/ArrangeSelectionDialog'));
const ThemeEditorDialog = lazy(() => import('./pages/ThemeEditorDialog'));

type Props = {
	session: Pick<ReturnType<typeof useLayoutSession>, 'askRevert' | 'setAskRevert' | 'cancelEdits'>;
	state: EditorState;
	stateRef: React.RefObject<EditorState>;
	solved: Solved;
	ops: EditorOps;
	editor: StageEditor;
	monitors: MonitorOption[];
	usage: ReturnType<typeof useDefinitionUsage>;
	/** The custom widget to ask about. */
	sharedEdit: string | null;
	onSharedEdit: (defId: string | null) => void;
	/** The natural sizes of what is being arranged. */
	arranging: ReadonlyMap<string, Rect> | null;
	onArranging: (natural: null) => void;
	themes: Themes;
	tryEffect: (effect: Effect) => Promise<EffectTrial>;
	onTrial: (effect: Effect | null) => void;
};

export default function StudioDialogs(props: Props) {
	const { session, state, stateRef, ops, editor, usage, sharedEdit, themes } = props;
	const { library, monitor, selectedId } = state;
	const { defs } = editor;
	const shared = library?.defs.find((def) => def.id === sharedEdit);
	const selected = selectedId ? lookup(selectedId, monitor) : null;
	const placed =
		selected && 'unit' in selected && 'def' in selected.unit && selected.unit.def === sharedEdit
			? selected.unit
			: null;
	const closeShared = () => props.onSharedEdit(null);
	const editCopy = (defId: string) => {
		if (!placed) return defs.cloneDefToEdit(defId);
		// Only this one: it gets a widget of its own.
		const newId = `def-${crypto.randomUUID()}`;
		ops.commitOp((s) => makeIndependentCopy(s, placed.id, newId));
		defs.foldOpenDef();
		ops.dispatch({ type: 'enterDefEdit', defId: newId });
	};
	const closeThemeEditor = () => {
		if (!themes.themeEditorDirty || window.confirm('Discard theme edits?'))
			themes.setThemeEditorOpen(false);
	};

	return (
		<Suspense fallback={null}>
			{session.askRevert && (
				<Dialog title="Discard all unsaved changes?" onClose={() => session.setAskRevert(false)}>
					<Note>Your layout goes back to how you last saved it, on every monitor.</Note>
					<Actions>
						<Action tone="quiet" onClick={() => session.setAskRevert(false)}>
							Cancel
						</Action>
						<Action tone="primary" onClick={session.cancelEdits}>
							Discard changes
						</Action>
					</Actions>
				</Dialog>
			)}
			{shared && (
				<SharedWidgetEditDialog
					name={shared.name}
					usage={usage.label}
					locations={usage.locations.map(({ key, count }) => ({
						key: props.monitors.find((m) => m.key === key)?.label ?? key,
						count
					}))}
					loading={usage.loading}
					placement={placed !== null}
					onClose={closeShared}
					onEdit={() => {
						defs.openExistingDef(shared.id);
						closeShared();
					}}
					onCopy={() => {
						editCopy(shared.id);
						closeShared();
					}}
				/>
			)}
			{props.arranging && (
				<ArrangeSelectionDialog
					monitor={monitor}
					library={library}
					ids={editor.targets}
					measured={props.solved}
					natural={props.arranging}
					onClose={() => props.onArranging(null)}
					onApply={(source, next) => {
						if (stateRef.current.monitor !== source) return false;
						ops.commitOp(() => ({ monitor: next }));
						return true;
					}}
				/>
			)}
			{themes.themeEditorOpen && (
				<ThemeEditorDialog
					name={themes.themeDraftName}
					css={themes.themeDraft}
					onName={themes.setThemeDraftName}
					onCss={themes.setThemeDraft}
					onSave={themes.saveThemeEditor}
					onClose={closeThemeEditor}
					tryEffect={props.tryEffect}
					onPreview={props.onTrial}
				/>
			)}
		</Suspense>
	);
}
