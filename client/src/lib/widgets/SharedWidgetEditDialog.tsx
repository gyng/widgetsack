import { Action, Actions, Note } from '../studio/kit';
import Dialog from '../studio/Dialog';

export default function SharedWidgetEditDialog({
	name,
	usage,
	locations,
	loading,
	placement,
	onEdit,
	onCopy,
	onClose
}: {
	name: string;
	usage: string;
	locations: { key: string; count: number }[];
	loading: boolean;
	placement: boolean;
	onEdit: () => void;
	onCopy: () => void;
	onClose: () => void;
}) {
	return (
		<Dialog title={`Edit ${name}`} onClose={onClose}>
			<p>{usage}</p>
			<ul className="st-note">
				{locations.map((location) => (
					<li key={location.key}>
						{location.key}: {location.count}
					</li>
				))}
			</ul>
			<div className="st-gap-above">
				<Note>
					{placement
						? 'Edit only this one to turn it into a separate widget. Editing all copies also changes saved layouts.'
						: 'A copy leaves the original as it is. Editing all copies also changes saved layouts.'}
				</Note>
			</div>
			<Actions>
				<Action onClick={onCopy}>{placement ? 'Edit only this placement' : 'Make a copy'}</Action>
				<Action disabled={loading} onClick={onEdit}>
					Edit all linked copies
				</Action>
				<Action tone="quiet" onClick={onClose}>
					Cancel
				</Action>
			</Actions>
		</Dialog>
	);
}
