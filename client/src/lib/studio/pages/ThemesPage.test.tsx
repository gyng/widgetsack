import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AutoTheme } from '../../widgets/canvas/useAutoTheme';
import { readEffect, writeEffect } from '../../core/effect';
import { EFFECT_EXAMPLE } from '../../core/effectDocs';
import { blockEffect } from '../../widgets/shader/effectState';
import ThemesPage, { type ThemesPageProps } from './ThemesPage';

vi.mock('../../widgets/shader/EffectLayer', () => ({ default: () => null }));

const auto = (over: Partial<AutoTheme> = {}): AutoTheme => ({
	canAuto: true,
	busy: false,
	status: 'idle',
	run: vi.fn(() => Promise.resolve()),
	resetStatus: vi.fn(),
	...over
});
const page = (
	active = '',
	autoTheme = auto(),
	gpu: ThemesPageProps['gpu'] = null,
	hiddenByLayer = false,
	lock: ThemesPageProps['lock'] = null
) => {
	const onEditCss = vi.fn();
	const onGpuLimits = vi.fn();
	const onWidgetLayer = vi.fn();
	render(
		<ThemesPage
			themes={{
				groups: [
					{ key: 'dark', label: 'Dark', items: [{ value: 'builtin:nord', label: 'Nord' }] },
					{ key: 'gpu', label: 'GPU', items: [{ value: 'builtin:glass', label: 'Glass' }] }
				],
				userThemes: [{ value: 'mine', label: 'mine' }],
				active,
				onPick: vi.fn(),
				onEdit: vi.fn(),
				onDuplicate: vi.fn(),
				onDelete: vi.fn()
			}}
			lock={lock}
			gpu={gpu}
			onGpuLimits={onGpuLimits}
			hiddenByLayer={hiddenByLayer}
			onWidgetLayer={onWidgetLayer}
			options={{ overrides: {}, settings: [], onOption: vi.fn(), onSetting: vi.fn() }}
			onEditCss={onEditCss}
			autoTheme={autoTheme}
			tokens={{ values: {}, onSet: vi.fn(), onClear: vi.fn() }}
		/>
	);
	return { onEditCss, onGpuLimits, onWidgetLayer };
};
const openColors = () => fireEvent.click(screen.getByRole('button', { name: 'Custom values' }));

describe('ThemesPage', () => {
	it.each([
		['', 'New theme'],
		['builtin:nord', 'New from this theme'],
		['mine', 'Edit theme CSS']
	])('with "%s" active, the CSS action reads "%s"', (active, name) => {
		const { onEditCss } = page(active);
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Themes');
		fireEvent.click(screen.getByRole('button', { name }));
		expect(onEditCss).toHaveBeenCalledOnce();
	});

	it('warns about power beside the GPU themes, with a way to the limits', () => {
		const { onGpuLimits } = page();
		expect(screen.getByText(/use the graphics card and more battery/)).toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Limit them in Settings.' }));
		expect(onGpuLimits).toHaveBeenCalledOnce();
	});

	it('says when the widget layer keeps an effect off the desktop', () => {
		const { onWidgetLayer } = page('mine', auto(), null, true);
		expect(screen.getByText(/On your desktop this effect is off/)).toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Change the widget layer.' }));
		expect(onWidgetLayer).toHaveBeenCalledOnce();
	});

	it('says when the theme’s own effect is off', () => {
		const effect = readEffect(writeEffect('', { source: EFFECT_EXAMPLE }))!;
		blockEffect(effect.hash, 'It is too slow.');
		page('mine', auto(), {
			kind: 'custom',
			effect,
			picture: null,
			limits: { fps: 30, scale: 0.75 }
		});
		expect(screen.getByRole('alert')).toHaveTextContent('It is too slow.');
	});

	it('shows the preview, and takes colors from the background once opened', () => {
		const autoTheme = auto();
		page('', autoTheme);
		expect(screen.getByRole('group', { name: 'Theme preview' })).toBeVisible();
		openColors();
		fireEvent.click(screen.getByRole('button', { name: 'Use background image colors' }));
		expect(autoTheme.run).toHaveBeenCalledOnce();
	});

	it('is disabled while reading, and says how it ended', () => {
		page('', auto({ busy: true, status: 'done' }));
		openColors();
		expect(screen.getByRole('button', { name: 'Reading…' })).toBeDisabled();
		expect(screen.getByText('Applied to your widgets.')).toBeVisible();
	});

	it('reports a failure, and explains when there is no image to read', () => {
		page('', auto({ canAuto: false, status: 'fail' }));
		openColors();
		expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t read the image’s colors.');
		expect(screen.getByText(/set an image background first/)).toBeVisible();
	});

	it('gives every monitor one theme, or says whose this one is', () => {
		const onChange = vi.fn();
		page('', auto(), null, false, { on: true, onChange, monitor: 'DELL' });
		fireEvent.click(screen.getByLabelText('One theme for all monitors'));
		expect(onChange).toHaveBeenCalledWith(false);
		expect(screen.queryByText(/This theme is only for/)).toBeNull();
		for (const [monitor, whose] of [
			['DELL', 'DELL'],
			['', 'this monitor']
		]) {
			cleanup();
			page('', auto(), null, false, { on: false, onChange, monitor });
			expect(screen.getByText(`This theme is only for ${whose}.`)).toBeVisible();
		}
	});
});
