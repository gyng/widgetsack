// Container (organism): positions one widget and wires its sensor to the presentational meter.
// The meter stays prop-only; all subscription lives here. In edit mode a transparent overlay drags
// the widget and corner/edge handles resize it (canvas/useWidgetDrag.ts).
import {
	memo,
	useLayoutEffect,
	useMemo,
	useRef,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent
} from 'react';
import type { TelemetryHub } from '../core/telemetry';
import type { Rect, WidgetInstance } from '../core/layout';
import { selectionRequest } from './canvas/selectionRequest';
import { HANDLES, useWidgetDrag, type DragCallbacks } from './canvas/useWidgetDrag';
import { exprFieldsOf, getMeta } from '../core/widget';
import { registry } from './registry';
import { useSensor } from './useSensor';
import { useSensorMap } from './useSensorMap';
import { useFormulaFields } from '../formula/useFormula';
import { contextMenuAnchor } from './canvas/menuPosition';
import WidgetErrorBoundary from './WidgetErrorBoundary';
import './WidgetHost.css';

const NO_FORMULAS: Record<string, string> = {};

type Props = {
	hub: TelemetryHub;
	instance: WidgetInstance;
	editMode?: boolean;
	previewMode?: boolean;
	selected?: boolean;
	// This widget is part of a MULTI-selection (>1 selected). Gives it a focal, on-stage cue (a dashed
	// vs solid outline) so the user can see "more than one is selected" without reading the Inspector —
	// the count-blind Del/nudge slip lives here, where the gaze is.
	multi?: boolean;
	// Cross-highlight from the Outline tree (studio): glow this widget while its tree row is hovered.
	highlighted?: boolean;
	grid?: number;
	// Zoom factor of the surrounding world layer; pointer deltas (screen px) are divided by it.
	scale?: number;
	// Absolute rect to render at (the solver's result); defaults to instance.rect (floating).
	rect?: Rect;
	// Floating widgets free-move/resize; in-flow widgets are solver-positioned (select-only here).
	movable?: boolean;
	// CSS-layout (flow) mode: the widget fills its FlowNode slot (the parent owns position/size)
	// instead of absolutely positioning itself at `rect`. Used by the native-CSS render path.
	flow?: boolean;
	// What clicking selects (a group's descendants select the group), defaults to this widget.
	selectId?: string;
	// Styling hooks: the unique DOM id + the group/def this widget belongs to (data-w/def/group).
	domId?: string;
	defId?: string;
	groupId?: string;
	onContextMenu?: (e: { id: string; x: number; y: number }) => void;
	onControl?: (e: {
		id: string;
		sensor?: string;
		domain: string;
		service: string;
		data?: Record<string, unknown>;
	}) => void;
	// Report hover enter/leave (selectId) so the Canvas can cross-highlight the Outline row.
	onHover?: (id: string | null) => void;
	// Content-fit sizing: render the box at its natural (max-content) size instead of the solved rect,
	// and report the measured size up so the solver can lay out siblings against it (basis 'content').
	contentSize?: boolean;
	onMeasure?: (id: string, size: { w: number; h: number }) => void;
	// Whether to swallow this context menu: it follows a right-button drag. Armed by the Canvas, as
	// Chromium fires it on whatever is under the pointer, which may not be this widget.
	suppressContextMenu?: () => boolean;
} & DragCallbacks;

function WidgetHost({
	hub,
	instance,
	editMode = false,
	previewMode = false,
	selected = false,
	multi = false,
	highlighted = false,
	grid = 8,
	scale = 1,
	rect: rectProp,
	movable = true,
	flow = false,
	selectId: selectIdProp,
	domId: domIdProp,
	defId,
	groupId,
	onChange,
	onCommit,
	onCancel,
	onSelect,
	onDragOver,
	onDrop,
	onContextMenu,
	onControl,
	onHover,
	onSuppressContextMenu,
	suppressContextMenu,
	contentSize = false,
	onMeasure
}: Props) {
	const rect = rectProp ?? instance.rect;
	const selectId = selectIdProp ?? instance.id;
	const domId = domIdProp ?? instance.id;

	// Content-fit: observe the box's rendered size and report it (deduped) so the solver can size the
	// flow around it. Guarded for ResizeObserver (absent in the test DOM). Measured at natural size
	// because the box renders width/height:max-content in this mode (see the style below).
	const boxRef = useRef<HTMLDivElement | null>(null);
	const lastMeasured = useRef<{ w: number; h: number } | null>(null);
	useLayoutEffect(() => {
		if (!contentSize || !onMeasure || typeof ResizeObserver === 'undefined') return;
		const el = boxRef.current;
		/* v8 ignore next -- the layout effect runs only after the host div ref has attached. */
		if (!el) return;
		const report = () => {
			const w = Math.round(el.offsetWidth);
			const h = Math.round(el.offsetHeight);
			const last = lastMeasured.current;
			if (last && last.w === w && last.h === h) return; // dedupe → no solve churn
			lastMeasured.current = { w, h };
			onMeasure(domId, { w, h });
		};
		report();
		const ro = new ResizeObserver(report);
		ro.observe(el);
		return () => ro.disconnect();
	}, [contentSize, onMeasure, domId]);

	// A sentinel id keeps the hook valid for self-sourcing widgets (no sensor).
	const sensorState = useSensor(hub, instance.sensor ?? '__none__');
	// Home Assistant tiles also get the connection status so they can say "not configured" /
	// "offline" / "entity unavailable" instead of a bare dash (core/haTileState). No text sample
	// in this window's hub yet → `null` (the tile waits; the backend primes late windows with the
	// last status). Non-HA widgets subscribe to the sentinel and receive `undefined` (the meters'
	// legacy render).
	const isHaTile = instance.type.startsWith('ha.');
	const haStatusState = useSensor(hub, isHaTile ? 'ha.status' : '__none__');
	const haStatus: string | null | undefined = isHaTile
		? haStatusState.value?.kind === 'text'
			? haStatusState.value.value
			: null
		: undefined;
	const haStatusProps = isHaTile ? { haStatus } : undefined;
	// Config-driven multi-sensor binding (WidgetMeta.sensors): resolve the named id map from the
	// instance config and subscribe to each — the meter receives a `sensors` prop (name →
	// SensorState) and stays props-only (AGENTS.md §6). Undefined for single/no-sensor types.
	const sensorIds = useMemo(
		() => getMeta(instance.type)?.sensors?.(instance.config),
		[instance.type, instance.config]
	);
	const sensorMap = useSensorMap(hub, sensorIds);
	// Only passed when the meta declares the binding — never collide with a config key `sensors`
	// (e.g. the AI Briefing's sensor-id CSV) on types that don't.
	const multiSensorProps = sensorIds ? { sensors: sensorMap } : undefined;
	const Comp = registry[instance.type];
	// How this widget binds to its sensor drives the meter's value-shape (Phase 8).
	const binds = getMeta(instance.type)?.binds ?? 'scalar';
	// Interactive (catches clicks in passive mode) if the instance OR its type meta says so — the
	// meta fallback makes a type interactive for already-saved instances without re-creating them.
	const interactive = instance.interactive || getMeta(instance.type)?.interactive;
	const scalar =
		sensorState.value && sensorState.value.kind === 'scalar' ? sensorState.value.value : null;
	const rawValue = sensorState.value ? sensorState.value.value : null;
	const history = sensorState.history;
	// Formula support: evaluate any `kind:'expr'` config fields (e.g. a Gauge `value` of `mem.used / 2`,
	// or a Text template `CPU {round(cpu.total)}%`) in the sandbox and override the matching meter prop.
	// Empty for widgets with no formula fields → the WASM engine never loads (useFormulaFields gates it).
	const exprFields = useMemo(() => exprFieldsOf(getMeta(instance.type)), [instance.type]);
	const { overrides: formulaOverrides } = useFormulaFields(hub, exprFields, instance.config);
	// Formulas inside structured settings (WidgetMeta.formulas), evaluated the same way.
	const named = useMemo(
		() => getMeta(instance.type)?.formulas?.(instance.config),
		[instance.type, instance.config]
	);
	const namedFields = useMemo(
		() => Object.keys(named ?? {}).map((key) => ({ key, result: 'number' as const, target: key })),
		[named]
	);
	const { overrides: formulas } = useFormulaFields(hub, namedFields, named ?? NO_FORMULAS);
	const namedFormulaProps = named ? { formulas } : undefined;
	// The config passed to the meter, with the expr fields' OWN keys removed: a formula's config key
	// holds the raw source string (e.g. config.value = "cpu.total / 2"), and for a numeric field that
	// key IS the target prop — so without this the meter would receive the source string as its value
	// during every not-yet-resolved window (engine still loading, sensor unemitted, or eval error),
	// rendering NaN / the literal formula. Stripped → the bound sensor value (or –) shows until the
	// evaluated override lands. (formulaOverrides, spread last, then wins.)
	const meterConfig = useMemo(() => {
		if (exprFields.length === 0) return instance.config;
		const cfg = { ...instance.config };
		for (const f of exprFields) delete cfg[f.key];
		return cfg;
	}, [instance.config, exprFields]);
	// Error-boundary reset key: the widget's user-editable definition (type + config). Changing it
	// in the studio clears a caught crash and re-renders; the live sensor value is intentionally
	// excluded (see WidgetErrorBoundary). type prefixes the JSON object so the pair can't collide.
	const resetKey = useMemo(
		() => `${instance.type} ${JSON.stringify(instance.config)}`,
		[instance.type, instance.config]
	);

	const { action, ghost, bind } = useWidgetDrag({
		id: selectId,
		rect,
		movable,
		selected,
		grid,
		scale,
		onChange,
		onCommit,
		onCancel,
		onSelect,
		onDragOver,
		onDrop,
		onSuppressContextMenu
	});

	// A plugin widget (e.g. an HA light) asks to actuate; the host adds its identity and bubbles up —
	// the side-effecting Tauri call lives in the container (Canvas), not here (AGENTS.md §5/§6).
	const handleControl = (e: { domain: string; service: string; data?: Record<string, unknown> }) =>
		onControl?.({ id: instance.id, sensor: instance.sensor, ...e });

	const handleContextMenu = (e: ReactMouseEvent) => {
		if (!editMode) return;
		e.preventDefault();
		e.stopPropagation();
		// Swallow the contextmenu that trails a right-button free-move (consume-once, canvas-armed).
		if (suppressContextMenu?.()) return;
		onSelect?.({ id: selectId });
		// A keyboard-initiated contextmenu (Menu key / Shift+F10 on the focused overlay button) has no
		// pointer position — anchor the menu at this widget's box instead of the window corner.
		const at = contextMenuAnchor(e, e.currentTarget.getBoundingClientRect());
		onContextMenu?.({ id: selectId, x: at.x, y: at.y });
	};

	// Keyboard access to the edit overlay: it is a real button — the widget's ONE tab stop — so
	// Enter/Space select the widget the way a click does. (Move/resize stay pointer-only; Arrow nudges
	// are the Canvas's global keyboard control once selected; the resize handles are tab stops only
	// while the widget is selected, so tabbing across the stage is one stop per widget.)
	const handleOverlayKey = (e: ReactKeyboardEvent) => {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		e.preventDefault();
		onSelect?.(selectionRequest(selectId, e));
	};

	const cls = ['widget'];
	if (flow) cls.push('flow');
	if (editMode) cls.push('editable');
	if (selected) cls.push('selected');
	if (multi) cls.push('multi-member');
	if (highlighted) cls.push('hl');
	if (action !== null) cls.push('active');
	if (!editMode && interactive) cls.push('catch');
	if (action === 'flow') cls.push('dragging');

	// Resize handles stay ≥ 8px ON SCREEN regardless of stage zoom: the world layer scales everything
	// by `scale`, so the handle size in world units is 8 / scale (the same inverse the splitters use).
	const handleSize = { '--hs': `${8 / (scale || 1)}px` } as CSSProperties;

	return (
		<div
			ref={boxRef}
			className={cls.join(' ')}
			data-presentation={instance.tokens?.['--np-presentation-mode']}
			style={
				flow
					? // Slot mode (CSS layout): fill the FlowNode slot that owns position/size; only the
						// live drag ghost is applied here.
						{
							...handleSize,
							width: '100%',
							height: '100%',
							transform: `translate(${ghost.dx}px, ${ghost.dy}px)`
						}
					: {
							...handleSize,
							left: `${rect.x}px`,
							top: `${rect.y}px`,
							// Content-fit: let the box shrink-wrap its content (and report that size); otherwise
							// use the solved rect (which for a 'content' leaf already equals the measured size).
							width: contentSize ? 'max-content' : `${rect.w}px`,
							height: contentSize ? 'max-content' : `${rect.h}px`,
							transform: `translate(${ghost.dx}px, ${ghost.dy}px)`
						}
			}
			data-w={domId}
			data-type={instance.type}
			data-sensor={instance.sensor}
			data-def={defId}
			data-group={groupId}
			onContextMenu={handleContextMenu}
			onMouseEnter={onHover ? () => onHover(selectId) : undefined}
			onMouseLeave={onHover ? () => onHover(null) : undefined}
		>
			{Comp ? (
				<WidgetErrorBoundary resetKey={resetKey} label={instance.type}>
					{!instance.sensor || binds === 'none' ? (
						<Comp
							{...meterConfig}
							{...formulaOverrides}
							{...multiSensorProps}
							{...namedFormulaProps}
							{...haStatusProps}
							widgetId={instance.id}
							widgetInstanceId={domId}
							editMode={editMode}
							previewMode={previewMode}
							onControl={handleControl}
						/>
					) : binds === 'json' || binds === 'text' ? (
						<Comp
							value={rawValue}
							{...meterConfig}
							{...formulaOverrides}
							{...multiSensorProps}
							{...haStatusProps}
							onControl={handleControl}
						/>
					) : (
						<Comp
							value={scalar}
							history={history}
							{...meterConfig}
							{...formulaOverrides}
							{...multiSensorProps}
							onControl={handleControl}
						/>
					)}
				</WidgetErrorBoundary>
			) : (
				<div className="missing">?{instance.type}</div>
			)}

			{editMode && (
				<>
					<button
						type="button"
						className="drag-overlay"
						aria-label={`Move ${instance.type} widget`}
						{...bind('move')}
						onKeyDown={handleOverlayKey}
					/>
					{movable &&
						HANDLES.map((handle) => (
							<button
								key={handle}
								type="button"
								className={`handle ${handle}`}
								aria-label={`Resize ${handle}`}
								tabIndex={selected ? 0 : -1}
								{...bind(handle)}
							/>
						))}
				</>
			)}
		</div>
	);
}

// Memoized: Canvas owns ALL editor state, so any selection/hover/drag/menu tick re-renders Canvas.
// Without this every WidgetHost (and its sensor/formula machinery) reconciles on each interaction.
// The render-affecting props are primitives/stable refs and Canvas useCallback's the callbacks, so
// this memoizes cleanly — the single highest-leverage perf win in the studio tree.
export default memo(WidgetHost);
