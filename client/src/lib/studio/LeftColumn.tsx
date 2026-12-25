// Studio's left column: the navigation, and under it what belongs to the canvas: what is on the monitor,
// the catalog to add from, or the list of custom widgets.
import { modeOf } from '../core/layoutMode';
import { lazy, Suspense, type ReactNode } from 'react';
import { isContainer } from '../core/layoutTree';
import type { TelemetryHub } from '../core/telemetry';
import { copyToClipboard } from '../overlay';
import ErrorBoundary from '../widgets/ErrorBoundary';
import PalettePluginSetup from '../widgets/PalettePluginSetup';
import { lookup } from '../widgets/canvas/editorOps';
import type { EditorState } from '../widgets/canvas/types';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import type { SectionId } from '../widgets/canvas/studioSections';
import type { Plugin } from '../widgets/plugin';
import type { PaletteEntry } from '../core/catalogGroups';
import { StudioNav as Navigation } from './Frame';
import InlineName from './InlineName';
import { Action, Head, Note } from './kit';
import type { StudioNav } from './useStudioNav';

const Outline = lazy(() => import('../widgets/Outline'));
const WidgetCatalog = lazy(() => import('../widgets/WidgetCatalog'));
const DesignerListPanel = lazy(() => import('../widgets/DesignerListPanel'));

type Props = {
	nav: StudioNav;
	onNavigate: (id: SectionId) => void;
	onStage: boolean;
	hub: TelemetryHub;
	plugins: Plugin[];
	paletteTypes: PaletteEntry[];
	state: EditorState;
	dispatch: EditorOps['dispatch'];
	editor: StageEditor;
	/** The custom widget on the stage, and whether it is only being looked at. */
	widget: { name: string; previewing: boolean } | null;
	developer: boolean;
	onAdd: () => void;
	/** Asks first: every copy changes. */
	onEditWidget: (defId: string) => void;
};

/** Plugins with widgets that show nothing until they are set up. */
const NEED_SETUP: Record<string, { group: string; action?: string }> = {
	'home-assistant': { group: 'Home Assistant' },
	'ai-provider': { group: 'AI', action: 'Set up provider' }
};
const INTO = { row: 'this row', col: 'this column', grid: 'this grid' } as const;

export default function LeftColumn(props: Props) {
	const { nav, onStage } = props;
	return (
		<aside className="st-left" aria-label="Widgets">
			<Navigation active={nav.section} onSelect={props.onNavigate} />
			{/* A full page has the column to itself. */}
			{onStage && (
				<ErrorBoundary label="Left column" resetKey={nav.section} onCopy={copyToClipboard}>
					<Suspense
						fallback={
							<p className="st-mute" role="status">
								Loading…
							</p>
						}
					>
						{list(props)}
					</Suspense>
				</ErrorBoundary>
			)}
		</aside>
	);
}

function list(props: Props): ReactNode {
	const { nav, state, editor, widget } = props;
	const { defs, editingDefId, handleOp } = editor;
	if (nav.section === 'widget-designer' && (!widget || widget.previewing))
		return (
			<DesignerListPanel
				onNewFromWidget={defs.newFromWidget}
				library={state.library}
				editingDefId={editingDefId}
				previewName={widget?.name ?? null}
				actions={{ ...defs, openExistingDef: props.onEditWidget }}
			/>
		);
	if (widget?.previewing)
		return (
			<>
				<Head title="Preview" />
				<Note>Read-only. Clone it to make changes.</Note>
			</>
		);
	if (nav.adding) return <Catalog {...props} />;
	return (
		<Outline
			showIds={props.developer}
			header={
				<>
					<Head title={editingDefId ? 'Edit widget' : widget ? 'Parts' : 'Widgets'}>
						<Action aria-label="Add widget" onClick={props.onAdd}>
							Add
						</Action>
					</Head>
					{widget && editingDefId && (
						<div className="st-search">
							<InlineName
								key={`${editingDefId}:${widget.name}`}
								name={widget.name}
								ariaLabel="Custom widget name"
								onCommit={(name) => defs.renameWidget(editingDefId, name)}
							/>
						</div>
					)}
				</>
			}
			root={state.monitor.root}
			mode={state.mode.kind === 'layout' ? modeOf(state.monitor) : 'free'}
			floating={state.monitor.floating}
			selectedId={state.selectedId}
			selected={editor.selected}
			hoverId={editor.hoverId}
			onHover={editor.setHoverId}
			scopeLabel={widget?.name}
			onOp={handleOp}
			onNodeContextMenu={({ id, x, y }) => editor.openMenu(id, { x, y })}
		/>
	);
}

function Catalog(props: Props) {
	const { nav, onNavigate, hub, plugins, paletteTypes, state, dispatch, editor } = props;
	const { addTarget, defs } = editor;
	const selected = state.selectedId ? lookup(state.selectedId, state.monitor) : null;
	const container = selected && isContainer(selected) ? selected : null;
	const into = container ? INTO[container.kind] : (addTarget?.label ?? null);
	const setup = plugins
		.filter((plugin) => plugin.id in NEED_SETUP)
		.map((plugin) => [
			NEED_SETUP[plugin.id].group,
			<PalettePluginSetup
				key={plugin.id}
				hub={hub}
				id={plugin.id}
				name={plugin.name}
				sensor={plugin.statusSensor ?? ''}
				action={NEED_SETUP[plugin.id].action}
				onConfigure={(id) => {
					nav.setPluginId(id);
					onNavigate('plugins');
				}}
			/>
		]);
	return (
		<>
			<Head title="Add">
				<Action tone="quiet" onClick={() => nav.setAdding(false)}>
					Done
				</Action>
			</Head>
			<WidgetCatalog
				widgetTypes={paletteTypes}
				defs={state.library?.defs ?? []}
				editingDefId={editor.editingDefId}
				paletteSetup={Object.fromEntries(setup)}
				addInto={into}
				addTargetName={addTarget?.label ?? null}
				addDest={into ? `into ${into}` : 'floating'}
				onClearAddTarget={() => dispatch({ type: 'patch', patch: { addTarget: null } })}
				onOp={editor.handleOp}
				onDeleteDef={defs.deleteWidget}
				onPreviewTemplate={defs.previewTemplate}
			/>
		</>
	);
}
