// The canvas behind the widgets, for whichever GPU theme is on. The renderers load only when used.
import { lazy, Suspense } from 'react';
import type { Effect } from '../../core/effect';
import type { Picture } from '../../core/effectScene';
import type { GpuLimits } from '../../core/gpuLimits';
import type { TraceKind } from '../../core/traceScene';
import { currentWindowLabel } from '../../bridge/studioWindow';
import { Action, Note } from '../../studio/kit';
import { blockUnfinishedTrial, retryEffect, useEffectProblem } from './effectState';

const TraceLayer = lazy(() => import('./TraceLayer'));
const EffectLayer = lazy(() => import('./EffectLayer'));

// Before this window draws anything: if an effect hung it last time, leave that one off.
blockUnfinishedTrial(currentWindowLabel());

/** What a GPU theme draws, and with what. */
export type GpuView = { limits: GpuLimits } & (
	| { kind: TraceKind }
	| {
			kind: 'custom';
			effect: Effect;
			/** The picture under the effect: null = none can be read, undefined = not known yet. */
			picture: Picture | null | undefined;
	  }
);
type Props = GpuView & {
	/** Also draw the picture, where the page does not show it. */
	solid: boolean;
};

/** What its trouble is filed under. */
const idOf = (view: GpuView): string => (view.kind === 'custom' ? view.effect.hash : view.kind);

export default function GpuLayer({ solid, ...view }: Props) {
	const id = idOf(view);
	// Off: the theme shows without it. Coming back makes a new canvas, and so a new GPU context.
	if (useEffectProblem(id)) return null;
	return (
		<Suspense fallback={null}>
			{view.kind === 'custom' ? (
				<EffectLayer
					key={id}
					effect={view.effect}
					limits={view.limits}
					picture={view.picture}
					solid={solid}
				/>
			) : (
				<TraceLayer key={id} kind={view.kind} limits={view.limits} />
			)}
		</Suspense>
	);
}

/** Says why the theme's effect is off, and lets the user try it again. */
export function EffectNote({ view }: { view: GpuView }) {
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
