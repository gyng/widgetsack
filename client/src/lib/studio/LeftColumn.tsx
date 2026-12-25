// Studio's left column: the navigation, and beside it (under it in a small window) what belongs to the canvas: what is on the monitor,
// or the list of custom widgets.
import { modeOf } from '../core/layoutMode';
import { lazy, Suspense, type ReactNode } from 'react';
import { copyToClipboard } from '../overlay';
import ErrorBoundary from '../widgets/ErrorBoundary';
import type { EditorState } from '../widgets/canvas/types';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import { SETTINGS_PAGES } from '../widgets/canvas/settingsPages';
import type { SectionId } from '../widgets/canvas/studioSections';
import { onMac } from '../keyNames';
import { StudioNav as Navigation } from './Frame';
import InlineName from './InlineName';
import McpSwitch from './McpSwitch';
import { Action, Head, Item, Loading, Note } from './kit';
import type { StudioNav } from './useStudioNav';

const Outline = lazy(() => import('../widgets/Outline'));
const DesignerListPanel = lazy(() => import('../widgets/DesignerListPanel'));

type Props = {
	nav: StudioNav;
	inbox: number;
	onNavigate: (id: SectionId) => void;
	onStage: boolean;
	state: EditorState;
	editor: StageEditor;
	/** The custom widget on the stage, and whether it is only being looked at. */
	widget: { name: string; previewing: boolean } | null;
	developer: boolean;
	onAdd: () => void;
	/** Asks first: every copy changes. */
	onEditWidget: (defId: string) => void;
};

const AppleMark = () => (
	<svg className="st-apple" viewBox="0 0 16 16" aria-hidden="true">
		<path d="M10.6 1c.1 1-.3 1.900-.8 2.500-.6.7-1.500 1.200-2.400 1.100-.1-.9.4-1.900.9-2.500C8.900 1.500 9.900 1 10.600 1z" />
		<path d="M13.300 11.700c-.4.9-.6 1.300-1.100 2-.7 1-1.500 1.800-2.400 1.800s-1.200-.6-2.300-.6-1.500.6-2.400.6-1.600-.9-2.300-1.900C1 10.900.9 7.800 2 6.200c.8-1.200 2-1.800 3.200-1.800s1.900.6 2.900.6c.9 0 1.500-.6 2.900-.6 1 0 2.100.6 2.800 1.500-2.500 1.400-2.100 4.900-.5 5.800z" />
	</svg>
);

export default function LeftColumn(props: Props) {
	const { nav, onStage } = props;
	return (
		<aside className="st-left" aria-label="Widgets">
			<Navigation
				active={nav.section}
				inbox={props.inbox}
				mcp={<McpSwitch onFail={() => props.onNavigate('mcp')} />}
				onSelect={props.onNavigate}
			/>
			<div className="st-list">
				{nav.section === 'settings' && (
					<nav className="st-scroll" aria-label="Settings pages">
						<Head title="Settings" />
						{SETTINGS_PAGES.map((page) => (
							<Item
								key={page.id}
								name={
									<>
										{page.label}
										{page.id === 'menubar' && onMac && <AppleMark />}
									</>
								}
								quiet
								on={page.id === nav.settingsTab}
								aria-current={page.id === nav.settingsTab ? 'page' : undefined}
								onClick={() => nav.setSettingsTab(page.id)}
							/>
						))}
					</nav>
				)}
				{/* A full page has the column to itself. */}
				{onStage && (
					<ErrorBoundary label="Left column" resetKey={nav.section} onCopy={copyToClipboard}>
						<Suspense fallback={<Loading>the list</Loading>}>{list(props)}</Suspense>
					</ErrorBoundary>
				)}
			</div>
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
