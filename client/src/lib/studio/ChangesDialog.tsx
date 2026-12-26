import { t } from '../core/i18n';
import { layoutChanges, type Change } from '../core/layoutChanges';
import type { EditorState, MonitorOption } from '../widgets/canvas/types';
import Dialog from './Dialog';
import { Action, Actions, Label, Note } from './kit';

const what = (change: Change): string =>
	({
		Added: t('Added'),
		Removed: t('Removed'),
		Moved: t('Moved'),
		Resized: t('Resized'),
		Changed: t('Changed')
	})[change.what];

type Props = {
	state: EditorState;
	/** The monitor being edited. */
	open: string;
	monitors: MonitorOption[];
	/** Revert was pressed: discard what is listed? */
	revert: boolean;
	onClose: () => void;
	onSave: () => void;
	onDiscard: () => void;
};

/** What was changed, monitor by monitor. */
export default function ChangesDialog(props: Props) {
	const { state, open, monitors, revert, onClose } = props;
	const changes = state.savedBaseline ? layoutChanges(state, state.savedBaseline, open) : [];
	const places = [...new Set(changes.map(({ monitor }) => monitor))];
	const placeName = (key: string | undefined) =>
		key === undefined ? t('All monitors') : (monitors.find((m) => m.key === key)?.label ?? key);
	return (
		<Dialog title={revert ? 'Discard all these changes?' : 'Your changes'} onClose={onClose}>
			<Note>
				{revert
					? 'Your layout goes back to how it was when you opened Studio, or last chose Keep changes.'
					: 'They are saved as you make them. Keep changes makes this the layout that Revert goes back to.'}
			</Note>
			<div className="st-changes" tabIndex={0} role="group" aria-label="Your changes">
				{places.map((place) => (
					<section key={place ?? ''}>
						{(places.length > 1 || monitors.length > 1) && <Label>{placeName(place)}</Label>}
						<ul>
							{changes.map(
								(change, i) =>
									change.monitor === place && (
										<li key={i}>
											<span>{change.name}</span>
											<span className="st-mute">{what(change)}</span>
										</li>
									)
							)}
						</ul>
					</section>
				))}
			</div>
			<Actions>
				<Action tone="quiet" onClick={onClose}>
					{revert ? 'Cancel' : 'Close'}
				</Action>
				{revert ? (
					<Action tone="primary" onClick={props.onDiscard}>
						Discard changes
					</Action>
				) : (
					<Action tone="primary" onClick={props.onSave}>
						Keep changes
					</Action>
				)}
			</Actions>
		</Dialog>
	);
}
