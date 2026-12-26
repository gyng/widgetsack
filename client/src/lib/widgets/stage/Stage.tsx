// The stage: a monitor's wallpaper, GPU layer and widgets. Overlays and Studio both show it, and it knows
// nothing of either: an editor makes it editable by passing `editing`. Turning that on or off must never
// remount a widget (timers, embedded pages and media keep their state), so everything that differs is a
// prop, and what an editor draws among the widgets comes in as `children`.
import { memo, Profiler, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { Rect, WidgetInstance } from '../../core/layout';
import {
	isGroup,
	type Group,
	type Leaf,
	type Library,
	type MonitorLayout
} from '../../core/layoutTree';
import { resolveGroup, type Renderable } from '../../core/solve';
import type { TelemetryHub } from '../../core/telemetry';
import { copyToClipboard } from '../../overlay';
import BackgroundLayer from '../BackgroundLayer';
import ErrorBoundary from '../ErrorBoundary';
import FlowNode, { type RenderLeaf } from '../FlowNode';
import GroupFrame from '../GroupFrame';
import WidgetHost from '../WidgetHost';
import type { DragCallbacks } from '../canvas/useWidgetDrag';
import { recordWidgetRender } from '../canvas/widgetProfile';
import GpuLayer from '../shader/GpuLayer';
import { controlWidget } from './control';
import type { StageLayout } from './useStageLayout';
import type { StageLook } from './useStageLook';
import './Stage.css';

const GRID = 8;

/** What an editor adds to the stage. Keep its identity stable: every widget re-renders with it. */
export type StageEditing = {
	selectedId: string | null;
	selected: ReadonlySet<string>;
	/** Glowing, because the pointer is on it here or in the outline. */
	hoverId: string | null;
	/** Screen px per layout px, for what the pointer drags. */
	scale: number;
	callbacks: Required<DragCallbacks> & {
		onContextMenu: (e: { id: string; x: number; y: number }) => void;
		onHover: (id: string | null) => void;
		/** Double-clicked, with the part of it that is under the pointer. */
		onOpen?: (id: string, part?: string) => void;
		suppressContextMenu: () => boolean;
	};
	/** Alignment guides and where a drag would land. */
	marks: { guideXs: number[]; guideYs: number[]; line: Rect | null; area: Rect | null };
};

type Props = {
	hub: TelemetryHub;
	/** A render fault in the tree clears when this changes. */
	monitorKey: string;
	monitor: MonitorLayout;
	library: Library | undefined;
	layout: StageLayout;
	look: StageLook;
	worldRef: RefObject<HTMLDivElement | null>;
	/** Pans and zooms the world. Absent where it fills the window as it is. */
	view?: CSSProperties;
	/** The box the flow tree fills. Absent for the whole world. */
	frame?: Rect;
	/** The group whose parts these are, for its own CSS and colors. */
	frameId?: string;
	editing?: StageEditing | null;
	/** Show the widgets without letting them act: a template preview. */
	inert?: boolean;
	/** Draw the picture under a GPU effect too, where nothing else shows it. */
	solid?: boolean;
	/** Feed the Diagnostics page's "widget render cost". */
	profile?: boolean;
	/** Drawn under the widgets, in world coordinates. */
	children?: ReactNode;
};

const place = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });
/** A line keeps its middle and is as thin at every zoom. */
const thin = ({ x, y, w, h }: Rect, scale: number): Rect => {
	const d = Math.min(w, h);
	const by = d / scale;
	return w < h ? { x: x + (d - by) / 2, y, w: by, h } : { x, y: y + (d - by) / 2, w, h: by };
};
const control = (action: Parameters<typeof controlWidget>[0]) => void controlWidget(action);

function Stage({
	hub,
	monitorKey,
	monitor,
	library,
	layout,
	look,
	worldRef,
	view,
	frame,
	frameId,
	editing,
	inert = false,
	solid = false,
	profile = false,
	children
}: Props) {
	const byId = new Map(layout.renderables.map((r) => [r.id, r]));
	const editable = !!editing && !inert;
	const multi = !!editing && editing.selected.size > 1;
	const editProps = (selectId: string) => {
		if (!editing) return undefined;
		const selected = selectId === editing.selectedId || editing.selected.has(selectId);
		return {
			...editing.callbacks,
			editMode: editable,
			selected,
			multi: multi && selected,
			highlighted: selectId === editing.hoverId,
			grid: GRID,
			scale: editing.scale
		};
	};

	const host = (r: Renderable, flow: boolean) => {
		const widget = (
			<WidgetHost
				key={r.id}
				flow={flow}
				hub={hub}
				instance={r.instance}
				rect={r.rect}
				movable={r.movable}
				selectId={r.selectId}
				domId={r.id}
				defId={r.defId}
				groupId={r.groupId}
				previewMode={inert}
				onControl={control}
				{...editProps(r.selectId)}
			/>
		);
		if (!profile) return widget;
		return (
			<Profiler key={r.id} id={r.id} onRender={recordWidgetRender}>
				{widget}
			</Profiler>
		);
	};
	const flowLeaf: RenderLeaf = (leaf, id) => {
		const r = byId.get(id);
		if (r) return host(r, true);
		// Not measured yet, so there is nothing to select or drag.
		return (
			<WidgetHost
				flow
				hub={hub}
				instance={leaf.unit as WidgetInstance}
				domId={id}
				selectId={id}
				previewMode={inert}
			/>
		);
	};
	// Inside a floating group: its frame is what is selected, moved and resized, so what is in it only
	// acts, and only while nothing is being edited (Ungroup to edit one).
	const groupLeaf: RenderLeaf = (leaf, id) => {
		const r = byId.get(id);
		return (
			<WidgetHost
				flow
				hub={hub}
				instance={leaf.unit as WidgetInstance}
				domId={id}
				selectId={r?.selectId ?? id}
				rect={r?.rect}
				defId={r?.defId}
				groupId={r?.groupId}
				previewMode={inert || !!editing}
				onControl={control}
			/>
		);
	};
	const floating = (leaf: Leaf) => {
		if (!isGroup(leaf.unit)) {
			const r = byId.get(leaf.id);
			return r ? host(r, false) : null;
		}
		const group: Group = leaf.unit;
		const { child } = resolveGroup(group, library);
		return (
			<GroupFrame
				key={leaf.id}
				id={leaf.id}
				rect={layout.floatingGroupBox(leaf)}
				name={group.name}
				defId={group.def}
				{...editProps(leaf.id)}
			>
				{child && (
					<FlowNode
						node={child}
						parentKind="col"
						prefix={`${leaf.id}/`}
						renderLeaf={groupLeaf}
						library={library}
						fill
						hiddenIds={layout.hiddenIds}
					/>
				)}
			</GroupFrame>
		);
	};

	const { guideXs, guideYs, line, area } = editing?.marks ?? NO_MARKS;
	return (
		// One boundary around the whole world, so a fault in the layout tree degrades to a fallback (with
		// Reload / Copy error) instead of a blank window. A widget's own fault is caught in WidgetHost.
		<ErrorBoundary label="Stage" resetKey={monitorKey} onCopy={copyToClipboard}>
			<div ref={worldRef} className={view ? 'world scaled' : 'world'} style={view}>
				{look.desktop && (
					<img className="desktop-picture" src={look.desktop} alt="" draggable={false} />
				)}
				<BackgroundLayer spec={look.background} resolveSrc={look.resolveWallpaper} />
				{look.gpu && <GpuLayer {...look.gpu} solid={solid && !!look.picture} />}
				{look.glass.map((view, i) => (
					<GpuLayer
						key={view.kind === 'custom' ? view.glass : view.kind}
						{...view}
						solid={solid && !!look.picture && !look.gpu && i === 0}
					/>
				))}
				{children}
				{/* The flow tree, laid out by the browser. The world stays window-filling, so that measured
				    rects have a stable origin (monitor-local, for click-through). */}
				<div
					className="flow-frame"
					data-id={frameId}
					data-group={frameId && ''}
					style={{ position: 'absolute', ...(frame ? place(frame) : { inset: 0 }) }}
				>
					<FlowNode
						node={monitor.root}
						parentKind="col"
						renderLeaf={flowLeaf}
						library={library}
						fill
						hiddenIds={layout.hiddenIds}
					/>
				</div>
				{monitor.floating.map(floating)}
				{guideXs.map((x) => (
					<div key={`v${x}`} className="guide v" style={{ left: x }} />
				))}
				{guideYs.map((y) => (
					<div key={`h${y}`} className="guide h" style={{ top: y }} />
				))}
				{line && <div className="dropbar" style={place(thin(line, editing!.scale))} />}
				{area && <div className="dropzone" style={place(area)} />}
			</div>
		</ErrorBoundary>
	);
}

const NO_MARKS: StageEditing['marks'] = { guideXs: [], guideYs: [], line: null, area: null };

export default memo(Stage);
