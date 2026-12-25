// The Studio frame: the top line, the bottom line and the navigation around the three columns.
// Presentational only. StudioFrame.tsx passes the values and callbacks.
import type { LayoutMode } from '../core/layoutTree';
import { keys } from '../keyNames';
import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useAppUpdate } from '../appUpdate';
import { updateBadge } from '../core/updateNotice';
import { SECTIONS, type SectionId } from '../widgets/canvas/studioSections';
import { Action, Choice, Item } from './kit';
import { Wordmark } from './Wordmark';

export type FrameMenu = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	ref: Ref<HTMLDivElement>;
	onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
	items: { label: string; onSelect: () => void }[];
};

export function TopBar({
	menu,
	monitor,
	onMcp,
	dev,
	window: win
}: {
	menu: FrameMenu;
	monitor: ReactNode;
	/** Opens the settings that connect an outside agent. */
	onMcp: () => void;
	dev: boolean;
	window: { minimize: () => void; toggleMaximize: () => void; close: () => void };
}) {
	const menuId = useId();
	return (
		<header className="st-top" data-tauri-drag-region>
			<button
				type="button"
				className="st-wordmark"
				aria-label="Menu"
				aria-haspopup="menu"
				aria-expanded={menu.open}
				aria-controls={menuId}
				onClick={() => menu.onOpenChange(!menu.open)}
			>
				<Wordmark />
			</button>
			{menu.open && (
				<>
					<div
						className="st-backdrop"
						data-testid="menu-backdrop"
						onClick={() => menu.onOpenChange(false)}
					/>
					<div
						id={menuId}
						ref={menu.ref}
						className="st-menu st-menu-main"
						role="menu"
						aria-label="Studio menu"
						tabIndex={-1}
						onKeyDown={menu.onKeyDown}
					>
						{menu.items.map((item) => (
							<button
								key={item.label}
								type="button"
								role="menuitem"
								onClick={() => {
									menu.onOpenChange(false);
									item.onSelect();
								}}
							>
								{item.label}
							</button>
						))}
					</div>
				</>
			)}
			{monitor}
			{dev && (
				<span
					className="st-mute"
					title="Extra or debug copy, with its own separate settings"
					data-tauri-drag-region
				>
					dev
				</span>
			)}
			<span className="st-gap" data-tauri-drag-region />
			<Action
				tone="quiet"
				aria-label="MCP settings"
				title="Connect your own agent (MCP)"
				onClick={onMcp}
			>
				MCP
			</Action>
			<span className="st-window">
				<button type="button" aria-label="Minimize" onClick={win.minimize}>
					<svg viewBox="0 0 10 10" aria-hidden="true">
						<path d="M1 5h8" />
					</svg>
				</button>
				<button type="button" aria-label="Maximize or restore" onClick={win.toggleMaximize}>
					<svg viewBox="0 0 10 10" aria-hidden="true">
						<path d="M1.5 1.5h7v7h-7z" />
					</svg>
				</button>
				<button type="button" aria-label="Close" onClick={win.close}>
					<svg viewBox="0 0 10 10" aria-hidden="true">
						<path d="M1.5 1.5l7 7m0-7l-7 7" />
					</svg>
				</button>
			</span>
		</header>
	);
}

/** Every place in Studio, always in the same order at the top of the left column. */
export function StudioNav({
	active,
	onSelect
}: {
	active: SectionId;
	onSelect: (id: SectionId) => void;
}) {
	const badge = updateBadge(useAppUpdate());
	return (
		<nav className="st-nav" aria-label="Studio sections">
			{SECTIONS.map((section) => (
				<Item
					key={section.id}
					name={section.label}
					quiet
					on={section.id === active}
					data-section={section.id}
					data-gap={section.gap}
					aria-current={section.id === active ? 'page' : undefined}
					meta={section.id === 'settings' && badge ? `Update ${badge}` : undefined}
					onClick={() => onSelect(section.id)}
				/>
			))}
		</nav>
	);
}

const MODES = [
	{
		value: 'free',
		name: 'Free',
		title: 'Put widgets anywhere',
		picture: [
			[0, 1, 5, 5],
			[8, 4, 5, 5],
			[2, 9, 5, 5]
		]
	},
	{
		value: 'grid',
		name: 'Grid',
		title: 'Widgets sit in cells, and span whole ones',
		picture: [
			[1, 1, 5, 5],
			[8, 1, 5, 5],
			[1, 8, 5, 5],
			[8, 8, 5, 5]
		]
	},
	{
		value: 'flow',
		name: 'Flow',
		title: 'Widgets line up in columns and make room for each other',
		picture: [
			[1, 1, 5, 8],
			[1, 11, 5, 2],
			[8, 1, 5, 3],
			[8, 6, 5, 7]
		]
	}
] as const satisfies readonly { value: LayoutMode; [key: string]: unknown }[];

export type StageControls = {
	canUndo: boolean;
	canRedo: boolean;
	undo: () => void;
	redo: () => void;
	zoom: number;
	fit: () => void;
	zoomToContent: () => void;
	/** Something is selected, so zooming to the content means that. */
	selection: boolean;
	/** How widgets are arranged. Absent while one widget is open. */
	arrange?: { mode: LayoutMode; set: (mode: LayoutMode) => void };
	/** Present only in developer mode. */
	copyDebug?: () => void;
};

export function BottomBar({
	stage,
	dirty,
	justSaved,
	noSave,
	onSave,
	onRevert
}: {
	/** Absent on pages without a canvas. */
	stage?: StageControls;
	dirty: boolean;
	justSaved: boolean;
	/** Saving is offered elsewhere on the page. */
	noSave?: boolean;
	onSave: () => void;
	onRevert: () => void;
}) {
	return (
		<footer className="st-bottom">
			{stage && (
				<>
					<Action
						tone="quiet"
						title={`Undo (${keys('Ctrl+Z')})`}
						disabled={!stage.canUndo}
						onClick={stage.undo}
					>
						Undo
					</Action>
					<Action
						tone="quiet"
						title={`Redo (${keys('Ctrl+Y')})`}
						disabled={!stage.canRedo}
						onClick={stage.redo}
					>
						Redo
					</Action>
					<span className="st-mute" aria-label="Zoom level">
						{Math.round(stage.zoom * 100)}%
					</span>
					<Action tone="quiet" title="Show the whole monitor" onClick={stage.fit}>
						Fit
					</Action>
					<Action
						tone="quiet"
						title={stage.selection ? 'Zoom to what is selected' : 'Zoom to every widget'}
						onClick={stage.zoomToContent}
					>
						{stage.selection ? 'Zoom to selection' : 'Zoom to widgets'}
					</Action>
					{stage.arrange && (
						<Choice
							label="Arrange widgets"
							options={MODES}
							value={stage.arrange.mode}
							onChange={stage.arrange.set}
						/>
					)}
					{stage.copyDebug && (
						<Action tone="quiet" onClick={stage.copyDebug}>
							Copy debug info
						</Action>
					)}
				</>
			)}
			<span className="st-gap" />
			<span className="st-mute st-status" role="status">
				{noSave
					? ''
					: dirty
						? 'Live on your desktop until you save or revert'
						: justSaved
							? 'Layout saved'
							: 'Saved'}
			</span>
			{dirty && !noSave && (
				<>
					<Action tone="quiet" title="Go back to the last saved layout" onClick={onRevert}>
						Revert
					</Action>
					<Action tone="primary" title={`Keep these changes (${keys('Ctrl+S')})`} onClick={onSave}>
						Save
					</Action>
				</>
			)}
		</footer>
	);
}

/** A one-line message across the top of the canvas or page, with its answers on the right. */
export function Banner({
	urgent,
	className = '',
	children,
	actions
}: {
	urgent?: boolean;
	className?: string;
	children: ReactNode;
	actions: ReactNode;
}) {
	return (
		<div className={`st-banner ${className}`} role={urgent ? 'alert' : 'status'}>
			<span>{children}</span>
			{actions}
		</div>
	);
}
