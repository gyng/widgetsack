import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { readEffect, writeEffect } from '../../core/effect';
import { EFFECT_EXAMPLE } from '../../core/effectDocs';
import { blockEffect } from './effectState';
import EffectNote from '../../studio/pages/EffectNote';
import GpuLayer from './GpuLayer';

vi.mock('./TraceLayer', () => ({ default: ({ kind }: { kind: string }) => <i>trace {kind}</i> }));
vi.mock('./EffectLayer', () => ({ default: () => <i>effect</i> }));

const limits = { fps: 30, scale: 0.75 };

it('draws the widgets for a trace theme', async () => {
	render(<GpuLayer kind="overdrive" limits={limits} solid />);
	expect(await screen.findByText('trace overdrive')).toBeInTheDocument();
});

it('draws a theme’s own effect, says why when it is off, and tries again', async () => {
	const effect = readEffect(writeEffect('', { source: EFFECT_EXAMPLE }))!;
	render(
		<>
			<GpuLayer kind="custom" {...{ effect, limits }} picture={null} solid />
			<EffectNote view={{ kind: 'custom', effect, limits, picture: null }} />
		</>
	);
	expect(await screen.findByText('effect')).toBeInTheDocument();
	expect(screen.queryByRole('alert')).toBeNull();
	act(() => blockEffect(effect.hash, 'It is too slow.'));
	expect(screen.queryByText('effect')).toBeNull();
	expect(screen.getByRole('alert')).toHaveTextContent('off. It is too slow.');
	fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
	expect(screen.getByText('effect')).toBeInTheDocument();
});
