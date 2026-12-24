import { Action, Actions, Item } from '../studio/kit';
import Dialog from '../studio/Dialog';

const STARTS = [
	['Start from a widget or template', 'Catalog'],
	['Copy from My widgets', 'My widgets']
] as const;

export default function WidgetStartDialog({
	onChoose,
	onBlank,
	onClose
}: {
	onChoose: (tab: 'Catalog' | 'My widgets') => void;
	onBlank: () => void;
	onClose: () => void;
}) {
	return (
		<Dialog title="Start a widget" onClose={onClose}>
			<div className="st-outdent">
				{STARTS.map(([name, tab]) => (
					<Item key={tab} name={name} onClick={() => onChoose(tab)} />
				))}
			</div>
			<Actions>
				<Action onClick={onBlank}>Create blank widget</Action>
				<Action tone="quiet" onClick={onClose}>
					Cancel
				</Action>
			</Actions>
		</Dialog>
	);
}
