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

/** What is not saved yet, monitor by monitor. */
export default function ChangesDialog(props: Props) {
	const { state, open, monitors, revert, onClose } = props;
	const changes = state.savedBaseline ? layoutChanges(state, state.savedBaseline, open) : [];
	const places = [...new Set(changes.map(({ monitor }) => monitor))];
	const placeName = (key: string | undefined) =>
		key === undefined ? t('All monitors') : (monitors.find((m) => m.key === key)?.label ?? key);
	return (
		<Dialog title={revert ? 'Discard all unsaved changes?' : 'Unsaved changes'} onClose={onClose}>
			{revert && <Note>Your layout goes back to how you last saved it, on every monitor.</Note>}
			<div className="st-changes" tabIndex={0} role="group" aria-label="Unsaved changes">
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
						Save
					</Action>
				)}
			</Actions>
		</Dialog>
	);
}
