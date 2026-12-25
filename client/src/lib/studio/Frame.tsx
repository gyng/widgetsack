// The Studio frame: the top line, the bottom line and the navigation around the three columns.
// Presentational only. StudioFrame.tsx passes the values and callbacks.
import type { LayoutMode } from '../core/layoutTree';
import { keys } from '../keyNames';
import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useAppUpdate } from '../appUpdate';
import { updateBadge } from '../core/updateNotice';
import { SECTIONS, type SectionId } from '../widgets/canvas/studioSections';
import { Action, Item } from './kit';
import ModeChoice from './ModeChoice';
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
	dev,
	window: win
}: {
	menu: FrameMenu;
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

/** Every place in Studio, always in the same order at the top of the left column. MCP and
 * Settings, which are about the app and not the layout, keep to the bottom. */
export function StudioNav({
	active,
	mcp,
	inbox = 0,
	onSelect
}: {
	active: SectionId;
	/** The switch on its row. */
	mcp?: ReactNode;
	/** How many things wait in the Inbox. */
	inbox?: number;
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
					data-foot={section.foot}
					aria-current={section.id === active ? 'page' : undefined}
					meta={
						section.id === 'settings' && badge
							? `Update ${badge}`
							: section.id === 'inbox' && inbox
								? String(inbox)
								: undefined
					}
					thumb={section.id === 'mcp' && mcp}
					onClick={() => onSelect(section.id)}
				/>
			))}
		</nav>
	);
}

export type StageControls = {
	canUndo: boolean;
	canRedo: boolean;
	undo: () => void;
	redo: () => void;
	zoom: number;
	fit: () => void;
	/** Absent with one monitor. */
	fitAll?: () => void;
	zoomToContent: () => void;
	/** Something is selected, so zooming to the content means that. */
	selection: boolean;
	/** The desktop's own wallpaper behind the widgets. Absent while one widget is open. */
	wallpaper?: { on: boolean; toggle: () => void };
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
					{stage.fitAll && (
						<Action tone="quiet" title="Show every screen side by side" onClick={stage.fitAll}>
							All screens
						</Action>
					)}
					<Action
						tone="quiet"
						title={stage.selection ? 'Zoom to what is selected' : 'Zoom to every widget'}
						onClick={stage.zoomToContent}
					>
						{stage.selection ? 'Zoom to selection' : 'Zoom to widgets'}
					</Action>
					{stage.wallpaper && (
						<Action
							tone="quiet"
							title="Show your desktop wallpaper behind the widgets, only here in Studio"
							aria-pressed={stage.wallpaper.on}
							onClick={stage.wallpaper.toggle}
						>
							Wallpaper
						</Action>
					)}
					{stage.arrange && <ModeChoice mode={stage.arrange.mode} onChange={stage.arrange.set} />}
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
