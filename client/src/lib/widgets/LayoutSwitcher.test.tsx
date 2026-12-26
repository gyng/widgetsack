import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { newRule, type LayoutRule } from '../core/layoutRules';

const bridge = vi.hoisted(() => ({
	layoutRules: vi.fn(),
	setLayoutRules: vi.fn(),
	shownNames: vi.fn(),
	onLayoutSwitched: vi.fn()
}));
vi.mock('../bridge/layoutSwitch', () => bridge);
import LayoutSwitcher from './LayoutSwitcher';

const settle = () => act(async () => undefined);
const DESK = { key: 'default', label: 'Desk' };
const show = async (
	rules: LayoutRule[] = [],
	monitors = [DESK, { key: 'side', label: 'Side' }]
) => {
	bridge.layoutRules.mockResolvedValue(rules);
	const view = render(<LayoutSwitcher layoutNames={['Night', 'Work']} monitors={monitors} />);
	await settle();
	return view;
};
const pick = async (list: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: list }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
	await settle();
};
const press = async (name: string | RegExp) => {
	fireEvent.click(screen.getByRole('button', { name }));
	await settle();
};
const saved = (): LayoutRule[] => bridge.setLayoutRules.mock.lastCall![0];
const rule = (over: Partial<LayoutRule>): LayoutRule => ({
	...newRule('Night', 'default'),
	...over
});

beforeEach(() => {
	vi.resetAllMocks();
	bridge.setLayoutRules.mockResolvedValue([]);
	bridge.shownNames.mockResolvedValue({});
	bridge.onLayoutSwitched.mockResolvedValue(() => undefined);
});

it('adds a switch and sets the time and the days', async () => {
	await show();
	await pick('Add a layout switch', 'Night');
	expect(saved()).toMatchObject([
		{ layout: 'Night', monitor: 'default', when: { kind: 'asked' }, hotkey: null }
	]);
	await pick('When it shows', 'At a time of day');
	fireEvent.change(screen.getByLabelText('From'), { target: { value: '21:30' } });
	await settle();
	// Cleared for a moment while typing.
	fireEvent.change(screen.getByLabelText('To'), { target: { value: '' } });
	const days = within(screen.getByRole('group', { name: 'Days' })).getAllByRole('button');
	expect(screen.getByText(/^Every day/)).toBeVisible();
	fireEvent.click(days[5]);
	await settle();
	expect(saved()[0].when).toEqual({ kind: 'time', from: 1290, to: 420, days: [5] });
	expect(days[5]).toHaveAttribute('aria-pressed', 'true');
	expect(screen.getByText('On these days.')).toBeVisible();
	expect(screen.getByRole('button', { name: /Night.*21:30–07:00/ })).toBeVisible();
	await pick('Layout to show', 'Work');
	await pick('Monitor it shows on', 'Side');
	expect(saved()[0]).toMatchObject({ layout: 'Work', monitor: 'side' });
});

it('follows an app, and says when its shortcut is taken', async () => {
	await show([rule({ when: { kind: 'app', exe: '' } })], [DESK]);
	await press(/Night/);
	expect(screen.queryByRole('combobox', { name: 'Monitor it shows on' })).toBeNull();
	const app = screen.getByLabelText('App that switches it');
	fireEvent.blur(app);
	expect(bridge.setLayoutRules).not.toHaveBeenCalled();
	fireEvent.change(app, { target: { value: ' game.exe ' } });
	fireEvent.blur(app);
	await settle();
	expect(saved()[0].when).toEqual({ kind: 'app', exe: 'game.exe' });
	bridge.setLayoutRules.mockResolvedValue(['Ctrl+Alt+1']);
	await pick('Shortcut for it', 'Ctrl+Alt+1');
	expect(screen.getByText(/^Another app already uses/)).toBeVisible();
	await pick('Shortcut for it', 'None');
	expect(saved()[0].hotkey).toBeNull();
	expect(screen.queryByText(/^Another app already uses/)).toBeNull();
});

it('orders and removes them, and shows which one is on', async () => {
	let switched!: (shown: Record<string, string>) => void;
	const stop = vi.fn();
	bridge.onLayoutSwitched.mockImplementation(async (run) => {
		switched = run;
		return stop;
	});
	const view = await show([rule({}), rule({ layout: 'Work', monitor: 'gone' })]);
	act(() => switched({ gone: 'Work' }));
	expect(screen.getByRole('button', { name: /Work.*Showing now/ })).toBeVisible();
	await press(/Work/);
	expect(screen.getByText('A monitor that is off')).toBeVisible();
	await press('Move switch up');
	expect(saved().map((r) => r.layout)).toEqual(['Work', 'Night']);
	bridge.setLayoutRules.mockRejectedValueOnce('no disk space');
	await press('Remove switch');
	expect(saved().map((r) => r.layout)).toEqual(['Night']);
	expect(screen.getByText('Not saved: no disk space')).toBeVisible();
	view.unmount();
	await settle();
	expect(stop).toHaveBeenCalledOnce();
});

it('starts empty when the rules cannot be read, and on the first monitor there is', async () => {
	bridge.onLayoutSwitched.mockRejectedValue('no events');
	const view = await show([], []);
	view.unmount();
	bridge.layoutRules.mockRejectedValue('no backend');
	render(<LayoutSwitcher layoutNames={['Night']} monitors={[]} />);
	await settle();
	await pick('Add a layout switch', 'Night');
	expect(saved()[0].monitor).toBe('default');
});

it('changes only the switch that is open', async () => {
	await show([rule({}), rule({ layout: 'Work' })]);
	await press(/Work/);
	await pick('Monitor it shows on', 'Side');
	expect(saved().map((r) => r.monitor)).toEqual(['default', 'side']);
});
