import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Tokens } from '../../core/tokens';
import ThemeOptionFields from './ThemeOptionFields';

const steps = vi.hoisted(() => vi.fn());
vi.mock('../../bridge/fonts', () => ({ fontStepsOf: steps }));
beforeEach(() => steps.mockResolvedValue({ weights: [], widths: [] }));

const glow = {
	key: '--glow',
	label: 'Glow',
	value: '4px',
	choices: [
		{ value: '0px', label: 'Off' },
		{ value: '4px', label: 'Normal' }
	]
};
function show(overrides: Tokens = {}) {
	const onOption = vi.fn();
	const onSetting = vi.fn();
	render(
		<ThemeOptionFields
			overrides={overrides}
			settings={[glow]}
			onOption={onOption}
			onSetting={onSetting}
		/>
	);
	return { onOption, onSetting };
}
const box = (name: string) => screen.getByRole('combobox', { name });
function choose(name: string, option: string) {
	fireEvent.click(box(name));
	fireEvent.click(screen.getByRole('option', { name: option }));
}

it('shapes the pixel font, by name or in between', async () => {
	show();
	expect(screen.queryByRole('combobox', { name: 'Pixel shape' })).toBeNull();
	cleanup();
	steps.mockResolvedValueOnce({ weights: [], widths: [], shapes: true });
	const { onOption } = show({ '--np-font-shape': '30' });
	expect(await screen.findByRole('combobox', { name: 'Pixel shape' })).toHaveTextContent('Custom');
	choose('Pixel shape', 'Line');
	fireEvent.change(screen.getByRole('slider', { name: 'Blend shapes' }), {
		target: { value: '50' }
	});
	expect(onOption.mock.calls).toEqual([
		['shape', '80'],
		['shape', '50']
	]);
});

it('reports a chosen option', () => {
	const { onOption } = show();
	choose('Style', 'Vector');
	expect(onOption).toHaveBeenCalledWith('style', 'vector');
});

it('shows a value set by hand as Custom, which is not itself a choice', () => {
	const { onOption } = show({ '--np-font': 'Impact', '--glow': '7px' });
	expect(box('Font')).toHaveTextContent('Custom');
	expect(box('Glow')).toHaveTextContent('Custom');
	choose('Font', 'Custom');
	expect(onOption).not.toHaveBeenCalled();
});

it("stores a theme's setting only while it differs from the theme", () => {
	const { onSetting } = show({ '--glow': '0px' });
	expect(box('Glow')).toHaveTextContent('Off');
	choose('Glow', 'Normal');
	expect(onSetting).toHaveBeenCalledWith('--glow', '');
});

it('stores a setting that differs from the theme', () => {
	const { onSetting } = show();
	choose('Glow', 'Off');
	expect(onSetting).toHaveBeenCalledWith('--glow', '0px');
});

it('offers the weights and widths the font has', async () => {
	steps.mockResolvedValueOnce({
		weights: [{ value: '700', label: 'Bold' }],
		widths: [{ value: '75%', label: 'Condensed' }]
	});
	const { onOption } = show({ '--np-font-weight': '550' });
	expect(await screen.findByRole('combobox', { name: 'Font weight' })).toHaveTextContent('Custom');
	choose('Font weight', 'Bold');
	choose('Font width', 'Condensed');
	expect(onOption.mock.calls).toEqual([
		['weight', '700'],
		['width', '75%']
	]);
});

it('offers neither while the fonts are unknown', async () => {
	steps.mockRejectedValueOnce(new Error('no fonts'));
	const view = show();
	await Promise.resolve();
	expect(view.onOption).not.toHaveBeenCalled();
	expect(screen.queryByRole('combobox', { name: 'Font weight' })).toBeNull();
});
