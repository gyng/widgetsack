import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createWidget } from '../../core/widget';
import AppearanceFields from './AppearanceFields';

afterEach(() => document.documentElement.removeAttribute('style'));

function open(tokens?: Record<string, string>) {
	const onOp = vi.fn();
	const unit = { ...createWidget('clock', 'a'), ...(tokens ? { tokens } : {}) };
	render(
		<AppearanceFields unit={unit} cssDirty={false} cssLabel="css" onCss={vi.fn()} onOp={onOp} />
	);
	const glass = screen.getByRole('combobox', { name: 'Glass' });
	const pick = (option: string) => {
		fireEvent.click(glass);
		fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
		return (onOp.mock.lastCall![0] as { value: string }).value;
	};
	return { glass, pick };
}

it('puts glass behind one widget, and takes it away without leaving an override', () => {
	expect(open().pick('Clear')).toBe('clear');
});

it('shows the glass a widget has', () => {
	const { glass, pick } = open({ '--np-glass': 'clear' });
	expect(glass).toHaveTextContent('Clear');
	expect(pick('Off')).toBe('');
});

it('can leave a widget out where the theme has glass', () => {
	document.documentElement.style.setProperty('--np-glass', 'regular');
	const { glass, pick } = open();
	expect(glass).toHaveTextContent('Regular');
	expect(pick('Off')).toBe('none');
});

it('takes a value it does not know as off', () => {
	expect(open({ '--np-glass': 'frosty' }).glass).toHaveTextContent('Off');
});
