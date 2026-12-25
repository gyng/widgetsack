// The properties column: the selected widget, group or container, its own settings first and everything
// else in sections. Emits `LayoutOp`s; all state and persistence live in the editor. The parts are in
// lib/studio/properties/. With `pane="add"` it shows the widget catalog instead.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
	AlignH,
	AlignV,
	Container,
	GridSpec,
	LayoutMode,
	Group,
	LayoutNode,
	Length,
	Rect,
	WidgetDef,
	WidgetInstance
} from '../core/layoutTree';
import { hasOptionFor } from '../core/params';
import { getMeta, type ConfigField } from '../core/widget';
import type { Code } from '../studio/properties/CodeSection';
import ContainerProperties from '../studio/properties/ContainerProperties';
import { dirtyKeys } from '../studio/properties/dirty';
import GroupProperties from '../studio/properties/GroupProperties';
import { isOpen, rememberOpen } from '../studio/properties/remembered';
import { useConfigDraft } from '../studio/properties/useConfigDraft';
import { useNodeJson } from '../studio/properties/useNodeJson';
import WidgetProperties from '../studio/properties/WidgetProperties';
import { nodeName } from '../core/nodeName';
import type { Cells } from '../core/cells';
import { GridFields } from '../studio/properties/fields';
import Part from '../studio/properties/Part';
import { Action, Actions, Head, MoreMenu, Note, type MenuItem } from '../studio/kit';
import { readOverlayPrefs } from './canvas/overlayPrefs';
import type { LayoutOp } from './ops';
import WidgetCatalog from './WidgetCatalog';
import '../studio/properties/properties.css';

type Props = {
	onEditDefinition?: (id: string) => void;
	onArrange?: () => void;
	/** Remove every widget. Only while there is one. */
	onClear?: () => void;
	/** Its data comes from a plugin that has to be set up. */
	setup?: { label: string; onOpen: () => void };
	/** A group is open already: those in it can't be. */
	nested?: boolean;
	definitionUsageLabel?: string;
	definitionLocations?: { key: string; count: number }[];
	onRefreshUsage?: () => void;
	contextLabels?: { id: string; label: string }[];
	widget?: WidgetInstance | null;
	container?: Container | null;
	groupUnit?: Group | null;
	def?: WidgetDef | null; // the selected group's def (for params)
	defs?: WidgetDef[]; // the whole library (for insert / delete)
	editingDefId?: string | null; // the definition being designed: never insertable into itself
	// Manual-save baseline (item 2): the selected node / tokens as they were at the last save, so
	// changed fields can be flagged. `baseTokens === null` = no baseline (overlay / nothing saved);
	// `nodeIsNew` = the selected node didn't exist at the last save → all its fields read dirty.
	baseWidget?: WidgetInstance | null;
	baseContainer?: Container | null;
	baseGroup?: Group | null;
	nodeIsNew?: boolean;
	isGridCell?: boolean; // the selected container is a grid cell → show cell sizing fields
	containerBox?: Rect | null; // the selected container's solved box — caps pad/gap to it (guardrail)
	placement?: 'flow' | 'floating' | null;
	/** In grid mode: the cells, and the grid behind them. */
	cells?: Cells | null;
	grid?: GridSpec;
	/** Only free placement mixes with the main column. */
	mode?: LayoutMode;
	widgetBasis?: Length; // the selected in-flow leaf's main-axis basis (drives the grow toggle)
	widgetHalign?: AlignH; // the selected leaf's horizontal placement within its box (default 'fill')
	widgetValign?: AlignV; // the selected leaf's vertical placement within its box (default 'fill')
	// In the studio this docks as the full-height right rail (vs a floating box on an overlay).
	docked?: boolean;
	workspace?: boolean;
	pane?: 'add' | 'configure' | 'hidden';
	addRequest?: number;
	widgetTypes?: { type: string; label: string; category?: string }[]; // palette (8a)
	paletteSetup?: Record<string, ReactNode>;
	configFields?: ConfigField[]; // typed config schema for the selected widget (8a)
	sensors?: string[];
	// Optional id → display metadata, so HA (and other) sensor ids show a friendly label + unit in
	// the dropdown instead of the raw id. Missing entries just render the bare id.
	sensorMeta?: Record<string, { label?: string; unit?: string }>;
	// Runtime options for a `catalog:'audioOutputs'` select field (the spectrum widget's device picker).
	audioOutputs?: { id: string; name: string }[];
	// Runtime options for a `catalog:'microphones'` select (the transcribe widget's mic picker).
	microphones?: { id: string; name: string }[];
	// Runtime options for a `catalog:'displayNames'` select (the monitor-switch widget's monitor
	// picker). `id` is the GDI device name (\\.\DISPLAYn), `name` the friendly/EDID label.
	displayNames?: { id: string; name: string }[];
	onOp?: (op: LayoutOp) => void;
	// Deleting a library def from the Inspector routes through the container (which checks whether the
	// def is in use and explains the block, matching the Widget-designer list) instead of the reducer's
	// silent no-op. Falls back to a plain `deleteDef` op when not provided (e.g. the overlay).
	onDeleteDef?: (defId: string, name: string) => void;
	// Jump to the widget designer's read-only preview of a built-in template (the preview buttons in the
	// Templates palette). Supplied by the studio editor (useDefEditor.previewTemplate); absent on an
	// overlay, where there is no designer to jump to.
	onPreviewTemplate?: (templateId: string) => void;
	// The full selected node (Leaf or Container), for the "Data" tab's JSON/YAML representation — a
	// structured, agent-friendly view that can be edited and applied back via the `replaceNode` op.
	node?: LayoutNode | null;
	// Copy helper supplied by the container (keeps the Tauri clipboard adapter out of this component).
	onCopy?: (text: string) => void;
	// Sticky add target (editor state): the container new palette widgets land in, set by "＋ Add into
	// this container" on a selected container. The palette header shows a chip naming it (with a ✕
	// that clears it). `addTargetLabel` is the friendly name; absent → the id.
	addTarget?: string | null;
	addTargetLabel?: string;
	onSetAddTarget?: (id: string) => void;
	onClearAddTarget?: () => void;
};

const KIND_LABEL: Record<Container['kind'], string> = { row: 'Row', col: 'Column', grid: 'Grid' };

// Home Assistant ids for the action editor, from the `ha.<id>` sensors (not the `.state` values, nor
// `ha.status`, which is the connection).
const haEntities = (sensors: string[]): string[] =>
	sensors
		.filter((id) => id.startsWith('ha.') && !id.endsWith('.state'))
		.map((id) => id.slice('ha.'.length))
		.filter((id) => id.includes('.'));

export default function Inspector({
	onEditDefinition,
	onArrange,
	onClear,
	setup,
	nested = false,
	definitionUsageLabel = 'Linked copies share this widget.',
	definitionLocations = [],
	onRefreshUsage,
	contextLabels = [],
	widget = null,
	container = null,
	groupUnit = null,
	def = null,
	defs = [],
	editingDefId = null,
	baseWidget = null,
	baseContainer = null,
	baseGroup = null,
	nodeIsNew = false,
	isGridCell = false,
	containerBox = null,
	placement = null,
	cells,
	grid,
	mode = 'free',
	widgetBasis,
	widgetHalign,
	widgetValign,
	docked = false,
	workspace = false,
	pane,
	addRequest = 0,
	widgetTypes = [],
	paletteSetup = {},
	configFields = [],
	sensors = [],
	sensorMeta = {},
	audioOutputs = [],
	microphones = [],
	displayNames = [],
	onOp,
	onDeleteDef,
	onPreviewTemplate,
	node = null,
	onCopy,
	addTarget = null,
	addTargetLabel,
	onSetAddTarget,
	onClearAddTarget
}: Props) {
	const op = (next: LayoutOp) => onOp?.(next);
	const selected = widget ?? groupUnit ?? container;

	// Where a new widget lands: the selected container, else the one chosen with "Add inside", else it
	// floats. Same order as editorOps.currentContainer, so the catalog names the real destination.
	const addTargetName = addTarget ? (addTargetLabel ?? addTarget) : null;
	const addInto = container ? `this ${KIND_LABEL[container.kind].toLowerCase()}` : addTargetName;

	// Without panes (on an overlay) the panel shows the catalog or the properties: the catalog when
	// nothing is selected, the properties on a selection.
	const [addOpen, setAddOpen] = useState(!selected);
	const [hadSelection, setHadSelection] = useState(!!selected);
	if (!!selected !== hadSelection) {
		setHadSelection(!!selected);
		setAddOpen(!selected);
	}
	useEffect(() => {
		if (addRequest) setAddOpen(true);
	}, [addRequest]);
	const catalogShown = pane ? pane === 'add' : addOpen;

	const [showHelp, setShowHelp] = useState(() => isOpen('Help'));
	const dirty = useMemo(
		() =>
			dirtyKeys(
				{ widget, container, group: groupUnit },
				{ widget: baseWidget, container: baseContainer, group: baseGroup },
				nodeIsNew
			),
		[widget, container, groupUnit, baseWidget, baseContainer, baseGroup, nodeIsNew]
	);
	const entities = useMemo(() => haEntities(sensors), [sensors]);

	// Both text editors outlive their section, so closing it, or selecting something else, keeps or
	// commits what was typed.
	const draft = useConfigDraft(widget, (id, config) =>
		op({ op: 'patchWidget', id, patch: { config } })
	);
	const json = useNodeJson(node, (next) => op({ op: 'replaceNode', id: next.id, node: next }));
	const code: Code = { node, json, onCopy, onOp: op };

	const editedDef = editingDefId ? defs.find(({ id }) => id === editingDefId) : undefined;
	// The actions of whatever is selected, in one place and one order for widgets, groups and containers.
	const menu = (id: string): (MenuItem | false)[] => {
		const does = (label: string, next: LayoutOp, title?: string): MenuItem => ({
			label,
			title,
			onSelect: () => op(next)
		});
		const evened = container && (container.colFr?.length || container.rowFr?.length);
		return [
			!!def && {
				label: 'Edit shared widget',
				onSelect: () =>
					onEditDefinition ? onEditDefinition(def.id) : op({ op: 'editDef', defId: def.id })
			},
			!!groupUnit && !def && !nested && does('Edit parts', { op: 'openPanel', id }),
			does('Duplicate', { op: 'duplicate', ids: [id] }),
			!container &&
				mode === 'free' &&
				placement === 'floating' &&
				does('Move into main column', { op: 'dock', id }),
			!container &&
				mode === 'free' &&
				placement === 'flow' &&
				does('Place freely', { op: 'float', id }),
			workspace && !!node && !!onArrange && { label: 'Arrange…', onSelect: onArrange },
			!!evened &&
				does(
					'Even out cells',
					{ op: 'distributeEvenly', containerId: id },
					'Undo dragged column and row sizes'
				),
			!!def &&
				does(
					'Unlink',
					{ op: 'unlink', id },
					'Keep this copy as it is, apart from the shared widget'
				),
			!!groupUnit && does('Ungroup', { op: 'ungroup', id }, 'Split into separate widgets'),
			!def && does('Save to My widgets', { op: 'makeWidget', id }),
			!!widget &&
				does(
					'Reset',
					{ op: 'resetWidget', id },
					"Restore this widget's default settings, CSS and sensor"
				),
			configFields.some((field) => field.help || field.details) && {
				label: showHelp ? 'Hide explanations' : 'Explain settings',
				onSelect: () => {
					setShowHelp(!showHelp);
					rememberOpen('Help', !showHelp);
				}
			},
			{ label: 'Remove', danger: true, onSelect: () => op({ op: 'remove', id }) }
		];
	};

	const title = (): ReactNode => {
		if (container)
			return <span title={`Container · ${container.id}`}>{KIND_LABEL[container.kind]}</span>;
		if (widget) {
			const name = getMeta(widget.type)?.label ?? widget.type;
			const called = node ? nodeName(node) : name;
			return (
				<span title={`${name} (${widget.type}) · ${widget.id}`}>
					{called === name ? name : `${called} · ${name}`}
				</span>
			);
		}
		return (
			<textarea
				className="st-name"
				rows={1}
				aria-label="Name"
				data-dirty={dirty.has('name')}
				title={`${def ? 'Custom widget' : 'Group'} · ${groupUnit!.id}`}
				placeholder={def?.name ?? 'Group'}
				spellCheck={false}
				value={groupUnit!.name ?? ''}
				onChange={(e) =>
					op({
						op: 'patchGroup',
						id: groupUnit!.id,
						patch: { name: e.currentTarget.value.replace(/\n/g, ' ') }
					})
				}
				onKeyDown={(e) => {
					if (e.key !== 'Enter') return;
					e.preventDefault();
					e.currentTarget.blur();
				}}
			/>
		);
	};
	// Read defensively: older prefs have no such key.
	const developer = !!(readOverlayPrefs() as { developerMode?: boolean }).developerMode;
	const parents = workspace ? contextLabels.filter((at) => at.id && at.id !== selected?.id) : [];

	return (
		<section
			data-pane={pane}
			aria-label={pane === 'add' ? 'Add' : 'Properties'}
			hidden={pane === 'hidden'}
			// `inspector` and `docked` carry no style here. Canvas and the browser tests look for them.
			className={['st', 'st-props', 'inspector', docked && 'docked'].filter(Boolean).join(' ')}
		>
			{/* Stays mounted while closed, so a search or a half-filled setup is still there later. */}
			{(!pane || pane === 'add') && (
				<div className="st-props-add" hidden={!catalogShown}>
					{!pane && (
						<Head title="Add">
							{selected && (
								<Action tone="quiet" onClick={() => setAddOpen(false)}>
									Done
								</Action>
							)}
						</Head>
					)}
					<WidgetCatalog
						widgetTypes={widgetTypes}
						defs={defs}
						editingDefId={editingDefId}
						paletteSetup={paletteSetup}
						addInto={addInto}
						addTargetName={addTargetName}
						addDest={addInto ? `into ${addInto}` : 'floating'}
						onClearAddTarget={onClearAddTarget}
						onOp={onOp}
						onDeleteDef={onDeleteDef}
						onPreviewTemplate={onPreviewTemplate}
					/>
				</div>
			)}
			{!catalogShown && (
				<>
					{selected && parents.length > 0 && (
						<nav className="st-props-path" aria-label="Editing context">
							{parents.map((at) => (
								<Action key={at.id} tone="quiet" onClick={() => op({ op: 'select', id: at.id })}>
									{at.label}
								</Action>
							))}
						</nav>
					)}
					{selected && (
						<Head title={title()}>
							<MoreMenu name="Widget actions" items={menu(selected.id)} />
						</Head>
					)}
					<div className="st-scroll">
						{developer && selected && <Note>{selected.id}</Note>}
						{container ? (
							<ContainerProperties
								key={container.id}
								container={container}
								dirty={dirty}
								box={containerBox}
								isGridCell={isGridCell}
								sensors={sensors}
								sensorMeta={sensorMeta}
								code={code}
								onAddInside={() => {
									onSetAddTarget?.(container.id);
									setAddOpen(true);
								}}
								onOp={op}
							/>
						) : widget ? (
							<>
								{setup && (
									<Actions>
										<Action onClick={setup.onOpen}>{setup.label}</Action>
									</Actions>
								)}
								<WidgetProperties
									key={widget.id}
									widget={widget}
									saved={baseWidget}
									fields={configFields}
									context={{
										dirty,
										showHelp,
										sensors,
										entities,
										catalogs: {
											audioOutputs: { none: 'System default', items: audioOutputs },
											microphones: { none: 'System default', items: microphones },
											displayNames: { none: 'Primary monitor', items: displayNames }
										}
									}}
									sensorMeta={sensorMeta}
									placement={placement}
									cells={cells}
									basis={widgetBasis}
									halign={widgetHalign}
									valign={widgetValign}
									draft={draft}
									code={code}
									fixedType={!!editedDef && hasOptionFor(editedDef, widget.id)}
									onOp={op}
								/>
							</>
						) : groupUnit ? (
							<GroupProperties
								key={groupUnit.id}
								group={groupUnit}
								saved={baseGroup}
								def={def}
								defs={defs}
								dirty={dirty}
								placement={placement}
								cells={cells}
								basis={widgetBasis}
								halign={widgetHalign}
								valign={widgetValign}
								usage={{
									label: definitionUsageLabel,
									locations: definitionLocations,
									onRefresh: onRefreshUsage
								}}
								code={code}
								onOp={op}
							/>
						) : (
							<>
								<Note>Select a widget to edit it, or add one.</Note>
								{grid && (
									<Part title="Grid" startOpen>
										<GridFields
											grid={grid}
											onChange={(next) => op({ op: 'setGrid', grid: next })}
										/>
									</Part>
								)}
								{onClear && (
									<Actions>
										<Action tone="quiet" onClick={onClear}>
											Clear this monitor
										</Action>
									</Actions>
								)}
							</>
						)}
						{!pane && <Action onClick={() => setAddOpen(true)}>Add widget</Action>}
					</div>
				</>
			)}
		</section>
	);
}
