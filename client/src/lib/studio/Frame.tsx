// The Studio frame: the top line, the bottom line and the navigation around the three columns.
// Presentational only. StudioFrame.tsx passes the values and callbacks.
import type { LayoutMode } from '../core/layoutTree';
import { keys } from '../keyNames';
import type { ReactNode } from 'react';
import { useAppUpdate } from '../appUpdate';
import { updateBadge } from '../core/updateNotice';
import { SECTIONS, type SectionId } from '../widgets/canvas/studioSections';
import { Action, Item } from './kit';
import LanguageMenu from './LanguageMenu';
import ModeChoice from './ModeChoice';
import type { SwitchLanguage } from './useLanguageSwitch';
import { Wordmark } from './Wordmark';

export function TopBar({
	dev,
	version,
	onLanguage,
	window: win
}: {
	dev: boolean;
	/** Null until it is known. */
	version: string | null;
	onLanguage: SwitchLanguage;
	window: { minimize: () => void; toggleMaximize: () => void; close: () => void };
}) {
	return (
		<header className="st-top" data-tauri-drag-region>
			<span className="st-wordmark" data-tauri-drag-region>
				<Wordmark />
			</span>
			{version && (
				<span className="st-version st-mute" data-tauri-drag-region>
					v{version}
				</span>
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
			<LanguageMenu onChoose={onLanguage} />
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
	unwritten,
	justSaved,
	noSave,
	onSave,
	onChanges,
	onRevert
}: {
	/** Absent on pages without a canvas. */
	stage?: StageControls;
	/** There are changes that Revert would undo. */
	dirty: boolean;
	/** They could not be saved by themselves. */
	unwritten?: boolean;
	justSaved: boolean;
	/** Saving is offered elsewhere on the page. */
	noSave?: boolean;
	onSave: () => void;
	/** Show what is not saved yet. */
	onChanges: () => void;
	/** Absent while there is something else to answer first. */
	onRevert?: () => void;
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
						<span className="st-spare">
							<Action tone="quiet" onClick={stage.copyDebug}>
								Copy debug info
							</Action>
						</span>
					)}
				</>
			)}
			<span className="st-gap" />
			<span className="st-mute st-status" role="status">
				{noSave
					? ''
					: unwritten
						? 'Not saved yet'
						: dirty
							? 'Saved automatically'
							: justSaved
								? 'Layout saved'
								: 'Saved'}
			</span>
			{(dirty || unwritten) && !noSave && (
				<>
					{!unwritten && (
						<Action tone="quiet" title="List what you changed" onClick={onChanges}>
							See changes
						</Action>
					)}
					{dirty && onRevert && (
						<Action tone="quiet" title="Undo these changes together" onClick={onRevert}>
							Revert
						</Action>
					)}
					{unwritten && (
						<Action
							tone="primary"
							title={`Keep these changes (${keys('Ctrl+S')})`}
							onClick={onSave}
						>
							Save
						</Action>
					)}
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
