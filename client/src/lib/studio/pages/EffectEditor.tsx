// The code of a theme's GPU effect, under its CSS. Each version is compiled and timed away from the
// screen first; the canvas shows it once that works, so a typo leaves the last good one there.
import { useEffect, useRef, useState } from 'react';
import {
	effectErrorText,
	joinEffect,
	readEffect,
	splitEffect,
	writeEffect,
	type Effect,
	type EffectError,
	type EffectTrial
} from '../../core/effect';
import { EFFECT_STARTER } from '../../core/effectDocs';
import CssEditor from '../../widgets/CssEditor';
import { Action, Label, Note } from '../kit';

/** Wait for a pause in typing. */
const PAUSE = 400;
const NONE: EffectError[] = [];

export type EffectEditorProps = {
	/** The whole stylesheet, effect included. */
	css: string;
	onCss: (css: string) => void;
	tryEffect: (effect: Effect) => Promise<EffectTrial>;
	/** Show this one behind the widgets. */
	onPreview: (effect: Effect) => void;
	/** The code does not compile (any more), so it should not be saved. */
	onBroken: (broken: boolean) => void;
};

export default function EffectEditor({
	css,
	onCss,
	tryEffect,
	onPreview,
	onBroken
}: EffectEditorProps) {
	const { source } = splitEffect(css);
	const [opened] = useState(source ?? EFFECT_STARTER);
	const [trial, setTrial] = useState<EffectTrial | null>(null);
	const works = useRef(JSON.stringify(readEffect(css)));
	const calls = useRef({ tryEffect, onPreview, onBroken });
	useEffect(() => {
		calls.current = { tryEffect, onPreview, onBroken };
	});
	useEffect(() => {
		let stale = false;
		const effect = readEffect(css);
		const settle = (next: EffectTrial | null) => {
			setTrial(next);
			const broken = !!next && 'errors' in next;
			calls.current.onBroken(broken);
			if (!broken) works.current = JSON.stringify(effect);
		};
		// Not to be saved until it has been tried.
		if (effect && JSON.stringify(effect) !== works.current) calls.current.onBroken(true);
		const timer = setTimeout(async () => {
			if (!effect) return settle(null);
			const next = await calls.current.tryEffect(effect);
			if (stale) return;
			settle(next);
			if ('msPerFrame' in next) calls.current.onPreview(effect);
		}, PAUSE);
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	}, [css]);

	const without = splitEffect(css).css;
	if (source === null)
		return (
			<Action onClick={() => onCss(writeEffect(css, { source: EFFECT_STARTER, still: true }))}>
				Add effect
			</Action>
		);
	return (
		<>
			<div className="st-head">
				<Label>Effect</Label>
				<Action
					tone="quiet"
					disabled={source === opened}
					onClick={() => onCss(joinEffect(without, opened))}
				>
					Revert
				</Action>
				<Action tone="quiet" onClick={() => onCss(writeEffect(css, null))}>
					Remove
				</Action>
			</div>
			<CssEditor
				className="te-effect"
				value={source}
				onChange={(next) => onCss(joinEffect(without, next))}
				glsl={{ errors: trial && 'errors' in trial ? trial.errors : NONE }}
				ariaLabel="Effect code"
			/>
			{trial && 'errors' in trial && (
				<pre className="te-errors" role="alert">
					{effectErrorText(trial.errors)}
				</pre>
			)}
			{trial && 'refused' in trial && <Note tone="error">{trial.refused}</Note>}
			{trial && 'msPerFrame' in trial && (
				<Note live>
					{trial.msPerFrame} ms per frame{trial.drawn ? '' : '. It draws nothing'}
				</Note>
			)}
		</>
	);
}
