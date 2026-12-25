// Free, Grid or Flow: how a monitor's widgets are arranged. In Studio's bottom line and in desktop edit mode.
import type { LayoutMode } from '../core/layoutTree';
import { Choice } from './kit';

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

export default function ModeChoice({
	mode,
	onChange
}: {
	mode: LayoutMode;
	onChange: (mode: LayoutMode) => void;
}) {
	return <Choice label="Arrange widgets" options={MODES} value={mode} onChange={onChange} />;
}
