import { Action } from '../studio/kit';
import Icon from './Icon';

/** Rows, or a live sample above each row. */
export default function CatalogViewToggle({
	tiles,
	onChange
}: {
	tiles: boolean;
	onChange: (tiles: boolean) => void;
}) {
	return (
		<Action
			tone="quiet"
			aria-label="Previews"
			aria-pressed={tiles}
			title="Previews: show a sample of each widget"
			onClick={() => onChange(!tiles)}
		>
			<Icon name="image" size={18} />
		</Action>
	);
}
