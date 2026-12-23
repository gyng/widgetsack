import type { Group, Library } from '../core/layoutTree';
import { groupChartState, setGroupChartsSmooth } from '../core/groupCharts';
import { Field, Switch } from '../studio/kit';

type Props = { group: Group; library: Library; onChange: (group: Group) => void };

/** One switch for every chart in a group. */
export default function GroupChartOptions({ group, library, onChange }: Props) {
	const state = groupChartState(group, library);
	if (!state.count) return null;
	const mixed = state.value === 'mixed';
	const help = [
		mixed && 'Some charts are smooth.',
		group.def && 'A change makes this a separate copy.'
	]
		.filter(Boolean)
		.join(' ');
	return (
		<Field label="Smooth charts" help={help}>
			<Switch
				aria-label="Smooth charts"
				aria-checked={mixed ? 'mixed' : state.value === 'on'}
				checked={state.value === 'on'}
				ref={(input) => {
					if (input) input.indeterminate = mixed;
				}}
				onChange={(event) =>
					onChange(setGroupChartsSmooth(group, event.currentTarget.checked, library))
				}
			/>
		</Field>
	);
}
