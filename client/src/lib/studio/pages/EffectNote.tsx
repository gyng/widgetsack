import { idOf, type GpuView } from '../../widgets/shader/GpuLayer';
import { retryEffect, useEffectProblem } from '../../widgets/shader/effectState';
import { Action, Note } from '../kit';

/** Says why the theme's effect is off, and lets the user try it again. */
export default function EffectNote({ view }: { view: GpuView }) {
	const id = idOf(view);
	const problem = useEffectProblem(id);
	if (!problem) return null;
	return (
		<div className="st-effect-off">
			<Note tone="error">This theme’s effect is off. {problem}</Note>
			<Action onClick={() => retryEffect(id)}>Try again</Action>
		</div>
	);
}
