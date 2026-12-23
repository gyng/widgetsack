import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readEffect, writeEffect, type EffectTrial } from '../../core/effect';
import EffectEditor from './EffectEditor';

vi.mock('../../widgets/CssEditor', () => ({
	default: (props: {
		value: string;
		ariaLabel: string;
		glsl: { errors: { line: number }[] };
		onChange: (value: string) => void;
	}) => (
		<textarea
			aria-label={props.ariaLabel}
			data-lines={props.glsl.errors.map((e) => e.line).join()}
			value={props.value}
			onChange={(e) => props.onChange(e.currentTarget.value)}
		/>
	)
}));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const good: EffectTrial = { msPerFrame: 1.5, changePerSecond: 0, drawn: true };
const pause = () => act(() => vi.advanceTimersByTimeAsync(500));

function setup(css: string, tryEffect = vi.fn(async (): Promise<EffectTrial> => good)) {
	const onPreview = vi.fn();
	const onBroken = vi.fn();
	const now = { css };
	function Host() {
		const [value, setValue] = useState(css);
		now.css = value;
		return <EffectEditor css={value} onCss={setValue} {...{ tryEffect, onPreview, onBroken }} />;
	}
	render(<Host />);
	return { now, onPreview, onBroken, tryEffect };
}
const type = (value: string) =>
	fireEvent.change(screen.getByLabelText('Effect code'), { target: { value } });

it('adds a starter to a plain theme, and takes it out again', async () => {
	const { now, onPreview } = setup('a { color: red; }');
	await pause();
	expect(onPreview).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
	expect(readEffect(now.css)).toMatchObject({ still: true });
	await pause();
	expect(screen.getByRole('status')).toHaveTextContent('1.5 ms per frame');
	expect(onPreview).toHaveBeenCalledOnce();
	expect(screen.getByRole('button', { name: 'Revert' })).toBeDisabled();
	fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
	expect(now.css).toBe('a { color: red; }');
});

it('keeps the last good version on the canvas while the code is broken', async () => {
	const answers: EffectTrial[] = [good, { errors: [{ line: 3, message: 'no such name' }] }];
	const { now, onPreview, onBroken } = setup(
		writeEffect('', { source: 'one' }),
		vi.fn(async () => answers.shift() ?? good)
	);
	await pause();
	type('two');
	await pause();
	expect(screen.getByRole('alert')).toHaveTextContent('line 3: no such name');
	expect(screen.getByLabelText('Effect code')).toHaveAttribute('data-lines', '3');
	expect(onBroken).toHaveBeenLastCalledWith(true);
	expect(onPreview).toHaveBeenCalledOnce();
	fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
	expect(readEffect(now.css)!.source).toBe('one');
	await pause();
	expect(onBroken).toHaveBeenLastCalledWith(false);
});

it('says when an effect may not run, or draws nothing, and ignores an answer that is out of date', async () => {
	let late: (trial: EffectTrial) => void = () => {};
	const answers = [
		new Promise<EffectTrial>((resolve) => (late = resolve)),
		Promise.resolve<EffectTrial>({ refused: 'It is too slow.' }),
		Promise.resolve<EffectTrial>({ ...good, drawn: false })
	];
	const { onPreview } = setup(
		writeEffect('', { source: 'one' }),
		vi.fn(() => answers.shift()!)
	);
	await pause();
	type('two');
	await act(async () => late(good));
	expect(onPreview).not.toHaveBeenCalled();
	await pause();
	expect(screen.getByRole('alert')).toHaveTextContent('It is too slow.');
	type('three');
	await pause();
	expect(screen.getByRole('status')).toHaveTextContent('It draws nothing');
});
