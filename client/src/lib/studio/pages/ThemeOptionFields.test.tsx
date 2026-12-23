import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Tokens } from '../../core/tokens';
import ThemeOptionFields from './ThemeOptionFields';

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

it('offers the pixel variants only for the pixel font', () => {
	show();
	expect(screen.queryByRole('combobox', { name: 'Font variant' })).toBeNull();
	show({ '--np-theme-font': 'pixel-line' });
	expect(box('Font variant')).toHaveTextContent('Line');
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
