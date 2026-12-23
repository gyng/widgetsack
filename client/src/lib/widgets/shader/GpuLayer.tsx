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

function OwnEffect({ effect, limits, picture, solid }: Extract<Props, { kind: 'custom' }>) {
	if (useEffectProblem(effect.hash)) return null; // off: the theme shows without it
	return <EffectLayer key={effect.hash} {...{ effect, limits, picture, solid }} />;
}

export default function GpuLayer(props: Props) {
	return (
		<Suspense fallback={null}>
			{props.kind === 'custom' ? (
				<OwnEffect {...props} />
			) : (
				<TraceLayer key={props.kind} kind={props.kind} limits={props.limits} />
			)}
		</Suspense>
	);
}

/** Says why the theme's effect is off, and lets the user try it again. */
export function EffectNote({ effect }: { effect: Effect }) {
	const problem = useEffectProblem(effect.hash);
	if (!problem) return null;
	return (
		<div className="st-effect-off">
			<Note tone="error">This theme’s effect is off. {problem}</Note>
			<Action onClick={() => retryEffect(effect.hash)}>Try again</Action>
		</div>
	);
}
