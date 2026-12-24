// Where everything on a monitor is. The browser lays out the flow tree and floating groups (FlowNode)
// and every rect is read back from the DOM; only floating widgets have a stored rect. The union has
// the shape the drag, snap, click-through and measuring code all read.
import { useCallback, useEffect, useMemo, type RefObject } from 'react';
import type { Rect, WidgetInstance } from '../../core/layout';
import {
	isGroup,
	type Group,
	type Leaf,
	type Library,
	type MonitorLayout
} from '../../core/layoutTree';
import { collectRenderables, resolveGroup, type Renderable, type Solved } from '../../core/solve';
import type { TelemetryHub } from '../../core/telemetry';
import { startWindowSource } from '../../windows/source';
import { collectMonitorConditions } from '../canvas/conditionVisibility';
import { useConditionHidden } from '../canvas/useConditionHidden';
import { useMeasuredRects } from '../canvas/useMeasuredRects';

type Options = {
	hub: TelemetryHub;
	monitor: MonitorLayout;
	library: Library | undefined;
	/** Holds every widget's element. */
	worldRef: RefObject<HTMLElement | null>;
	zoom: number;
	/** The box the flow tree fills. */
	workArea: Rect;
	/** Hide what a condition hides. Off while editing: hidden content must stay editable. */
	conditionsActive: boolean;
};

export type StageLayout = {
	solved: Solved;
	/** Only what was measured in the page: empty until the first measure. */
	measured: Solved;
	measuredRef: RefObject<Solved>;
	renderables: Renderable[];
	hiddenIds: ReadonlySet<string>;
	/** A floating group's stored box, or its natural one. */
	floatingGroupBox: (leaf: Leaf) => Rect;
};

export function useStageLayout({
	hub,
	monitor,
	library,
	worldRef,
	zoom,
	workArea,
	conditionsActive
}: Options): StageLayout {
	const conditions = useMemo(() => collectMonitorConditions(monitor, library), [monitor, library]);
	const hiddenIds = useConditionHidden(hub, conditions, conditionsActive);
	// Feed the open-window list (for appOpen conditions) only when it's actually needed.
	const watchWindows = conditionsActive && conditions.some((c) => c.condition.kind === 'appOpen');
	useEffect(() => (watchWindows ? startWindowSource(hub) : undefined), [watchWindows, hub]);

	// `monitor` is deliberately NOT a dep: tree edits reach the hook as DOM mutations (see the hook).
	const { measured, measuredRef } = useMeasuredRects({ worldRef, zoom, deps: [workArea] });
	const floatingGroupBox = useCallback(
		(leaf: Leaf): Rect => {
			const group = leaf.unit as Group;
			const { size } = resolveGroup(group, library);
			const at = (key: string, fallback: number) => {
				const value = group.config?.[key];
				return typeof value === 'number' ? value : fallback;
			};
			return { x: at('x', 0), y: at('y', 0), w: at('w', size.w), h: at('h', size.h) };
		},
		[library]
	);
	const solved = useMemo(() => {
		const all = new Map(measured);
		for (const leaf of monitor.floating) {
			if (!isGroup(leaf.unit)) all.set(leaf.id, { ...(leaf.unit as WidgetInstance).rect });
			else if (!all.has(leaf.id)) all.set(leaf.id, floatingGroupBox(leaf)); // not measured yet
		}
		return all;
	}, [measured, monitor.floating, floatingGroupBox]);
	const renderables = useMemo(
		() => collectRenderables(monitor, solved, library),
		[monitor, solved, library]
	);

	return useMemo(
		() => ({ solved, measured, measuredRef, renderables, hiddenIds, floatingGroupBox }),
		[solved, measured, measuredRef, renderables, hiddenIds, floatingGroupBox]
	);
}
