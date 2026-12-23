import { Action } from '../studio/kit';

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
			aria-pressed={tiles}
			title="Show a sample of each widget"
			onClick={() => onChange(!tiles)}
		>
			Previews
		</Action>
	);
}
