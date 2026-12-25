// The other screens around the one that is open, as they stand on the desk. They show their widgets but
// take no edits: a click opens one, and a widget can be dragged onto it.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { resolveThemeCss } from '../bridge/themes';
import type { Rect } from '../core/layout';
import type { Library, MonitorLayout } from '../core/layoutTree';
import type { Solved } from '../core/solve';
import { cssAttrValue, scopeSheet } from '../core/style';
import type { TelemetryHub } from '../core/telemetry';
import type { MonitorOption } from '../widgets/canvas/types';
import type { OverlayPrefs } from '../widgets/canvas/overlayPrefs';
import Stage from '../widgets/stage/Stage';
import { useStageLayout } from '../widgets/stage/useStageLayout';
import { useStageLook } from '../widgets/stage/useStageLook';
import StyleLayer from '../widgets/StyleLayer';
import MonitorPicker from './MonitorPicker';

export type OtherScreen = {
	key: string;
	name: string;
	/** Its box, seen from the corner of the open screen and in the px of that. */
	rect: Rect;
	/** Its place, to read its wallpaper by. */
	at: { x: number; y: number };
	/** How large its own px are there. */
	scale: number;
	monitor: MonitorLayout;
	theme: string;
};

type Shared = {
	hub: TelemetryHub;
	library: Library | undefined;
	/** The theme of the open screen, and its CSS. */
	theme: string;
	themeCss: string;
	tokenOverrides: Record<string, string>;
	prefs: OverlayPrefs;
	/** Show each one's own wallpaper. */
	wallpaper: boolean;
	/** Told where the widgets of every other screen are. */
	boxes: Map<string, Solved>;
};

const Picture = memo(function Picture({
	id,
	monitor,
	w,
	h,
	at,
	name: own,
	...shared
}: Shared & {
	id: string;
	monitor: MonitorLayout;
	w: number;
	h: number;
	at: { x: number; y: number };
	name: string;
}) {
	const { hub, library, theme, tokenOverrides, prefs, wallpaper, boxes } = shared;
	const worldRef = useRef<HTMLDivElement | null>(null);
	const [css, setCss] = useState<string | null>(null);
	const same = own === theme;
	useEffect(() => {
		if (same) return;
		let alive = true;
		void resolveThemeCss(own).then((text) => alive && setCss(text));
		return () => void (alive = false);
	}, [own, same]);
	const workArea = useMemo((): Rect => ({ x: 0, y: 0, w, h }), [w, h]);
	const view = useMemo(() => ({ width: w, height: h }), [w, h]);
	const layout = useStageLayout({
		hub,
		monitor,
		library,
		worldRef,
		workArea,
		conditionsActive: false
	});
	const { solved } = layout;
	useEffect(() => {
		boxes.set(id, solved);
		return () => void boxes.delete(id);
	}, [boxes, id, solved]);
	const look = useStageLook({
		monitor,
		library,
		selectedTheme: own,
		themeCss: same ? shared.themeCss : (css ?? ''),
		tokenOverrides,
		prefs,
		showBackground: true,
		at,
		showDesktop: wallpaper
	});
	// Effects run on the open screen only: each of them takes the graphics card.
	const still = useMemo(() => ({ ...look, gpu: null, glass: [] }), [look]);
	return (
		<>
			<StyleLayer css={scopeSheet(look.styleCss, `[data-screen="${cssAttrValue(id)}"]`)} />
			<Stage
				hub={hub}
				monitorKey={id}
				monitor={monitor}
				library={library}
				layout={layout}
				look={still}
				worldRef={worldRef}
				view={view}
				frame={workArea}
				inert
				solid
			/>
		</>
	);
});

const place = ({ x, y, w, h }: Rect) =>
	({ '--x': x, '--y': y, '--w': w, '--h': h }) as React.CSSProperties;

export default memo(function StudioScreens({
	open,
	others,
	monitors,
	over,
	onOpen,
	...shared
}: Shared & {
	open: string;
	others: readonly OtherScreen[];
	monitors: readonly MonitorOption[];
	/** What is dragged now would go to this one. */
	over: string | null;
	onOpen: (key: string) => void;
}) {
	const pickRef = useRef<HTMLDivElement>(null);
	// The screen that was opened with the keyboard is no button any more: go on from its name.
	const byKey = useRef(false);
	useEffect(() => {
		if (byKey.current) pickRef.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
		byKey.current = false;
	}, [open]);
	const { w, h } = monitors.find((m) => m.key === open)!;
	return (
		<>
			<div className="screens" inert>
				{others.map(({ key, rect: { x, y, w, h }, at, scale, monitor, theme }) => (
					<div
						key={key}
						className="screen"
						data-screen={key}
						style={
							{
								left: x,
								top: y,
								width: w / scale,
								height: h / scale,
								'--scale': scale
							} as React.CSSProperties
						}
					>
						<Picture
							{...shared}
							id={key}
							monitor={monitor}
							w={w / scale}
							h={h / scale}
							at={at}
							name={theme}
						/>
					</div>
				))}
			</div>
			{others.map(({ key, name, rect }) => (
				<button
					key={key}
					type="button"
					className="screen-open on-screen"
					data-over={over === key || undefined}
					aria-label={`Edit ${name}`}
					style={place(rect)}
					onClick={(event) => {
						byKey.current = event.detail === 0;
						onOpen(key);
					}}
				>
					<span className="screen-name">{name}</span>
				</button>
			))}
			<div key={open} className="screen-lit on-screen" style={place({ x: 0, y: 0, w, h })} />
			{/* Its name is the list of all of them. */}
			<div className="st screen-pick" ref={pickRef}>
				<MonitorPicker value={open} monitors={monitors} onChange={onOpen} />
			</div>
		</>
	);
});
