// Around the canvas: the top line, the bottom line, what the layout
// file has to say, and the edges that resize the columns.
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { useAppVersion } from './useAppVersion';
import { COMMANDS } from '../bridge/contract';
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from '../overlay';
import type { useLayoutSession } from '../widgets/canvas/useLayoutSession';
import type { PaneSizing } from '../widgets/canvas/usePaneSizes';
import { Banner, BottomBar, TopBar, type StageControls } from './Frame';
import { Action } from './kit';
import type { SwitchLanguage } from './useLanguageSwitch';

type Props = {
	session: ReturnType<typeof useLayoutSession>;
	onLanguage: SwitchLanguage;
	/** The welcome has its own Save. */
	welcoming: boolean;
	/** Absent on pages without a canvas. */
	stage?: StageControls;
	rightOpen: boolean;
	startResize: PaneSizing['startResize'];
	resizeKey: PaneSizing['resizeKey'];
};

/** Tells a --multi or debug instance from the installed release. */
function useDevInstance(): boolean {
	const [dev, setDev] = useState(false);
	useEffect(() => {
		invoke<boolean>(COMMANDS.isDevInstance)
			.then((value) => setDev(Boolean(value)))
			.catch(() => undefined);
	}, []);
	return dev;
}

const nativeWindow = {
	minimize: minimizeWindow,
	toggleMaximize: toggleMaximizeWindow,
	close: closeWindow
};

export default function StudioFrame(props: Props) {
	const { session } = props;
	const { externalChange, layoutBackup } = session;
	const dev = useDevInstance();
	const version = useAppVersion();

	return (
		<div className="st">
			<TopBar dev={dev} version={version} onLanguage={props.onLanguage} window={nativeWindow} />
			<BottomBar
				stage={props.stage}
				dirty={session.dirty}
				unwritten={session.unwritten}
				justSaved={session.savedFlash}
				noSave={props.welcoming}
				onSave={session.commitSave}
				onChanges={() => session.setAsking('see')}
				// The banner about another window's change offers to reload instead.
				onRevert={externalChange ? undefined : () => session.setAsking('revert')}
			/>
			{externalChange && (
				<Banner
					className="layout-banner"
					actions={
						<>
							<Action
								title="Drop the changes made here and load the layout from disk"
								onClick={session.reloadExternal}
							>
								Reload
							</Action>
							<Action
								tone="quiet"
								title="Keep editing; the next change here replaces the one on disk"
								onClick={session.keepMine}
							>
								Keep mine
							</Action>
						</>
					}
				>
					Layout changed on disk
				</Banner>
			)}
			{/* An empty layout loaded in place of one that can't be read. Without this it looks like lost
			    work. */}
			{layoutBackup && (
				<Banner
					urgent
					className="layout-banner"
					actions={
						<Action tone="quiet" onClick={session.dismissLayoutBackup}>
							Dismiss
						</Action>
					}
				>
					Couldn’t read widgets.json —{' '}
					{layoutBackup.failed
						? 'the backup failed (see the log); loaded an empty layout. Edits will not save until widgets.json is fixed or removed'
						: `${layoutBackup.path ? `backed up to ${layoutBackup.path}` : 'nothing to back up'}; loaded an empty layout. Rebuild here — saving writes a fresh file`}
				</Banner>
			)}
			{(props.rightOpen ? (['left', 'right'] as const) : (['left'] as const)).map((edge) => (
				<div
					key={edge}
					className={`pane-resize ${edge}`}
					role="separator"
					aria-orientation="vertical"
					aria-label={
						edge === 'left'
							? 'Resize the list (arrow keys; Shift for a larger step)'
							: 'Resize the details (arrow keys; Shift for a larger step)'
					}
					tabIndex={0}
					title="Drag to resize"
					onPointerDown={(e) => props.startResize(edge, e)}
					onKeyDown={(e) => props.resizeKey(edge, e)}
				/>
			))}
		</div>
	);
}
