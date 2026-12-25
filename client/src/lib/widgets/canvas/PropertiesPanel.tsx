// The properties of what is selected: one node, or what several have in common. With nothing selected,
// the catalog to add from. Works out what the
// inspectors show from the editor state; they only render it. Studio docks it as the right column, an
// overlay's edit mode floats it over the desktop.
import { lazy, Suspense, useCallback, useMemo, type ReactNode } from 'react';
import { editingDefinitionId, openBaseline } from '../../core/editorMode';
import type { WidgetInstance } from '../../core/layout';
import { findNode, findParent } from '../../core/layoutEdit';
import {
	isContainer,
	isGroup,
	isLeaf,
	type Container,
	type Group,
	type LayoutNode,
	type Leaf
} from '../../core/layoutTree';
import { sourceCatalogEntries } from '../../core/plugin';
import { sensorCatalog } from '../../core/sensors';
import type { TelemetryHub } from '../../core/telemetry';
import { getMeta, type ConfigField } from '../../core/widget';
import { selectionBreadcrumb } from '../../core/widgetContext';
import type { Solved } from '../../core/solve';
import { copyToClipboard } from '../../overlay';
import { Loading } from '../../studio/kit';
import { paletteSetup } from '../../studio/paletteSetup';
import ErrorBoundary from '../ErrorBoundary';
import type { LayoutOp } from '../ops';
import { bulkPatchConfig, bulkSetBasis, lookup } from './editorOps';
import { nodeName } from '../../core/nodeName';
import type { Cells } from '../../core/cells';
import { modeOf } from '../../core/layoutMode';
import type { GridSpec } from '../../core/layoutTree';
import { pluginOf, type Plugin } from '../plugin';
import { disambiguate } from './menuStack';
import { commonBasisMode, commonConfigFields } from './multiSelect';
import { canSaveSelectionWidget } from './selectionWidget';
import type { EditorState } from './types';
import type { EditorOps } from './useEditorModel';

const Inspector = lazy(() => import('../Inspector'));
const MultiInspector = lazy(() => import('../MultiInspector'));

type Named = { id: string; name: string };

/** What only Studio offers here. */
export type StudioProperties = {
	/** The custom widget being edited, for the path at the top. */
	editingName: string | null;
	usage: { label: string; locations: { key: string; count: number }[]; refresh: () => void };
	devices: { audioOutputs: Named[]; microphones: Named[]; displayNames: Named[] };
	/** Those to set up first say so in the catalog. */
	plugins: Plugin[];
	onEditDefinition: (id: string) => void;
	onArrange: () => void;
	/** Remove every widget from the monitor. */
	onClear: () => void;
	onDeleteDef: (id: string, name: string) => void;
	onPreviewTemplate: (id: string) => void;
	/** Open the settings of the plugin a widget gets its data from. */
	onSetUp: (pluginId: string) => void;
};

export type PropertiesProps = {
	state: EditorState;
	solved: Solved;
	hub: TelemetryHub;
	paletteTypes: { type: string; label: string; category?: string }[];
	monitorName: string;
	floatingIds: string[];
	/** In grid mode, the cells that widgets keep to. */
	cells?: Cells | null;
	grid?: GridSpec;
	/** Show ids beside names. */
	developer: boolean;
	/** Where the last widget from the catalog went, and so where the next one goes. */
	addTarget: { id: string; label: string } | null;
	/** Goes up each time the catalog should open here. */
	addRequest?: number;
	dispatch: EditorOps['dispatch'];
	commitOp: EditorOps['commitOp'];
	onOp: (op: LayoutOp) => void;
	onDelete: () => void;
	onAdd: () => void;
	studio?: StudioProperties;
};

const NO_FIELDS: ConfigField[] = [];
type Parts = {
	container: Container | null;
	group: Group | null;
	widget: WidgetInstance | null;
};
const parts = (node: LayoutNode | null): Parts => ({
	container: node && isContainer(node) ? node : null,
	group: node && isLeaf(node) && isGroup(node.unit) ? node.unit : null,
	widget: node && isLeaf(node) && !isGroup(node.unit) ? node.unit : null
});

export default function PropertiesPanel(props: PropertiesProps) {
	const { state, studio } = props;
	return (
		<aside
			className={studio ? 'st st-right' : 'st st-float st-float-right'}
			aria-label="Properties"
		>
			<ErrorBoundary label="Properties" resetKey={state.selectedId} onCopy={copyToClipboard}>
				<Suspense fallback={<Loading>the settings</Loading>}>
					{state.selectedIds.length > 1 ? <Several {...props} /> : <One {...props} />}
				</Suspense>
			</ErrorBoundary>
		</aside>
	);
}

/** The sensors to choose from, and names for them: "Kitchen Light" and not ha.light.kitchen. A catalog
 * walk, so only while something that can use one is selected, and afresh for each. */
function useSensorChoices(id: string | null, hub: TelemetryHub) {
	return useMemo(() => {
		if (id === null) return { sensors: [], sensorMeta: {} };
		const entries = sourceCatalogEntries();
		const named = entries.filter((e) => e.label || e.unit);
		return {
			sensors: sensorCatalog([...hub.sensorIds(), ...entries.map((e) => e.id)]),
			sensorMeta: Object.fromEntries(named.map(({ id, label, unit }) => [id, { label, unit }]))
		};
	}, [id, hub]);
}

function One(props: PropertiesProps): ReactNode {
	const { state, solved, hub, dispatch, studio, addTarget } = props;
	const { monitor, library, selectedId, savedBaseline } = state;
	const node = useMemo(
		() => (selectedId ? lookup(selectedId, monitor) : null),
		[selectedId, monitor]
	);
	const { container, group, widget } = parts(node);
	const leaf = node && isLeaf(node) ? node : null;

	// The same node at the last Save, to mark what changed since. Only Studio has a Save.
	const compare = studio ? savedBaseline : null;
	const saved =
		compare && selectedId ? lookup(selectedId, openBaseline(state.mode) ?? compare.monitor) : null;
	const base = parts(saved);

	const plugin = widget && studio ? pluginOf(widget.type) : undefined;
	const choices = useSensorChoices(widget || container ? selectedId : null, hub);
	const placement = !selectedId
		? null
		: monitor.floating.some((l) => l.id === selectedId)
			? 'floating'
			: findNode(monitor.root, selectedId)
				? 'flow'
				: null;

	return (
		<Inspector
			docked={!!studio}
			workspace={!!studio}
			contextLabels={[
				{ id: '', label: props.monitorName },
				...(studio?.editingName ? [{ id: '', label: studio.editingName }] : []),
				...selectionBreadcrumb(monitor, selectedId)
			]}
			node={node}
			widget={widget}
			container={container}
			groupUnit={group}
			def={library?.defs.find((d) => d.id === group?.def) ?? null}
			defs={library?.defs ?? []}
			editingDefId={editingDefinitionId(state.mode)}
			nested={state.mode.kind !== 'layout'}
			baseWidget={base.widget}
			baseContainer={base.container}
			baseGroup={base.group}
			nodeIsNew={!!(compare && node && !saved)}
			isGridCell={!!container && findParent(monitor.root, container.id)?.kind === 'grid'}
			// So that padding and gaps can't grow past the box and hide what is in it.
			containerBox={container ? (solved.get(container.id) ?? null) : null}
			placement={placement}
			cells={props.cells}
			grid={props.grid}
			mode={modeOf(monitor)}
			widgetBasis={leaf?.basis}
			widgetHalign={leaf?.halign}
			widgetValign={leaf?.valign}
			widgetTypes={props.paletteTypes}
			paletteSetup={studio && paletteSetup(studio.plugins, hub, studio.onSetUp)}
			configFields={(widget && getMeta(widget.type)?.configFields) ?? NO_FIELDS}
			{...choices}
			{...studio?.devices}
			definitionUsageLabel={studio?.usage.label}
			definitionLocations={studio?.usage.locations}
			onRefreshUsage={studio?.usage.refresh}
			onEditDefinition={studio?.onEditDefinition}
			setup={
				plugin?.setup
					? { label: plugin.setup, onOpen: () => studio?.onSetUp(plugin.id) }
					: undefined
			}
			onArrange={studio?.onArrange}
			onClear={
				state.mode.kind === 'layout' && monitor.floating.length + monitor.root.children.length > 0
					? studio?.onClear
					: undefined
			}
			onDeleteDef={studio?.onDeleteDef}
			onPreviewTemplate={studio?.onPreviewTemplate}
			onOp={props.onOp}
			onCopy={(text) => copyToClipboard(text)}
			addTarget={addTarget?.id ?? null}
			addTargetLabel={addTarget?.label}
			onSetAddTarget={(id) => {
				dispatch({ type: 'patch', patch: { addTarget: id } });
				props.onAdd();
			}}
			addRequest={props.addRequest}
			onClearAddTarget={() => dispatch({ type: 'patch', patch: { addTarget: null } })}
		/>
	);
}

function Several(props: PropertiesProps): ReactNode {
	const { state, hub, dispatch, commitOp, studio } = props;
	const { monitor, selectedIds } = state;
	const nodes = useMemo(
		() => selectedIds.map((id) => lookup(id, monitor)).filter((n): n is LayoutNode => n !== null),
		[selectedIds, monitor]
	);
	const fields = useMemo(
		() => commonConfigFields(nodes.flatMap((node) => parts(node).widget ?? [])),
		[nodes]
	);
	// Sizing is shared only when every one is in the layout: a floating widget ignores it.
	const basis = useMemo(() => {
		const inFlow = nodes.filter((n): n is Leaf => isLeaf(n) && !!findNode(monitor.root, n.id));
		if (!nodes.length || inFlow.length !== nodes.length) return null;
		return commonBasisMode(inFlow.map((l) => l.basis));
	}, [nodes, monitor.root]);
	const onPatchConfig = useCallback(
		(key: string, value: unknown) =>
			commitOp((s) =>
				bulkPatchConfig(s, key, value, undefined, (id) => hub.sensor(id).getSnapshot().value)
			),
		[commitOp, hub]
	);

	return (
		<MultiInspector
			docked={!!studio}
			items={disambiguate(
				nodes.map((node) => ({ id: node.id, label: nodeName(node) })),
				props.developer
			)}
			fields={fields}
			basis={basis}
			floatingIds={props.floatingIds}
			canSaveSelection={canSaveSelectionWidget(monitor, selectedIds)}
			onArrange={studio?.onArrange}
			onFocus={(id) => dispatch({ type: 'select', id })}
			onPatchConfig={onPatchConfig}
			onSetBasis={(mode) =>
				commitOp((s) =>
					bulkSetBasis(s, mode === 'grow' ? { fr: 1 } : mode === 'content' ? 'content' : undefined)
				)
			}
			onDelete={props.onDelete}
			onOp={props.onOp}
		/>
	);
}
