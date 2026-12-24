import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import UsageProvidersEditor from './UsageProvidersEditor';
import { defaultUsageProviders, usageSourceKey, type UsageProvider } from '../core/aiUsage';
import { readAiUsage } from './plugins/ai-usage-commands';

vi.mock('./plugins/ai-usage-commands', () => ({ readAiUsage: vi.fn() }));

const changed = vi.fn<(value: UsageProvider[]) => void>();
function Editor({ initial = defaultUsageProviders() }: { initial?: UsageProvider[] }) {
	const [value, setValue] = useState(initial);
	return (
		<UsageProvidersEditor
			value={value}
			onChange={(next) => {
				changed(next);
				setValue(next);
			}}
		/>
	);
}
const saved = () => changed.mock.lastCall![0];
const labels = () => saved().map((p) => p.label);
/** The provider's group, with its section open. */
const open = (name: string) => {
	const group = screen.getByRole('group', { name });
	const header = within(group).getAllByRole('button')[0];
	if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header);
	return within(group);
};
const pick = (root: { getByRole: typeof screen.getByRole }, name: string, option: string) => {
	fireEvent.click(root.getByRole('combobox', { name }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const press = (root: { getByRole: typeof screen.getByRole }, name: string) =>
	fireEvent.click(root.getByRole('button', { name }));

beforeEach(() => {
	localStorage.clear();
	changed.mockReset();
	vi.mocked(readAiUsage).mockReset().mockResolvedValue({ version: 1, metrics: [] });
});

describe('providers', () => {
	it('edits one without touching the others', () => {
		render(<Editor />);
		const codex = open('Codex');
		pick(codex, 'Icon', 'No icon');
		pick(codex, 'Layout', 'Detailed');
		fireEvent.click(codex.getByRole('checkbox', { name: 'Enabled' }));
		type(codex.getByLabelText('Label'), 'Work');
		expect(saved()[0]).toMatchObject({
			icon: 'none',
			compact: 'detailed',
			enabled: false,
			label: 'Work'
		});
		expect(saved()[1]).toEqual(defaultUsageProviders()[1]);
		expect(screen.getByRole('button', { name: 'Work off' })).toBeVisible();
	});

	it('moves and removes them, with the ends disabled', () => {
		render(<Editor />);
		expect(open('Codex').getByRole('button', { name: 'Move Codex up' })).toBeDisabled();
		expect(open('Claude').getByRole('button', { name: 'Move Claude down' })).toBeDisabled();
		press(screen, 'Move Codex down');
		expect(labels()).toEqual(['Claude', 'Codex']);
		press(screen, 'Move Codex up');
		expect(labels()).toEqual(['Codex', 'Claude']);
		press(screen, 'Remove Claude');
		expect(labels()).toEqual(['Codex']);
	});

	it('opens a new one, with the settings its source needs', () => {
		render(<Editor initial={[]} />);
		press(screen, 'Add provider');
		type(screen.getByLabelText('API key'), 'ROUTER_KEY');
		expect(saved()[0]).toMatchObject({ source: 'openrouter', env: 'ROUTER_KEY' });
		pick(screen, 'New usage provider', 'OMP');
		press(screen, 'Add provider');
		type(screen.getByLabelText('Provider id'), 'openrouter');
		expect(saved()[1]).toMatchObject({ source: 'omp', account: 'openrouter' });
	});

	it('gives each Claude provider its own profile and polling source', () => {
		render(<Editor />);
		expect(open('Codex').queryByLabelText('Profile')).toBeNull();
		type(open('Claude').getByLabelText('Profile'), '1');
		type(open('Claude').getByLabelText('Label'), 'First');
		pick(screen, 'New usage provider', 'Claude');
		press(screen, 'Add provider');
		type(open('claude').getByLabelText('Profile'), '2');
		const claudes = saved().filter((p) => p.source === 'claude');
		expect(claudes.map((p) => p.account)).toEqual(['1', '2']);
		expect(new Set(claudes.map(usageSourceKey)).size).toBe(2);
	});
});

describe('testing', () => {
	const test = (root: { getByRole: typeof screen.getByRole }) =>
		act(async () => press(root, 'Test / activate'));

	it('runs a custom command only once there is one, and falls back to the source as a name', async () => {
		render(<Editor initial={[]} />);
		pick(screen, 'New usage provider', 'Command');
		press(screen, 'Add provider');
		const custom = open('Custom provider');
		expect(custom.getByRole('button', { name: 'Test / activate' })).toBeDisabled();
		type(custom.getByLabelText('Custom provider usage command'), 'Get-Usage');
		await test(custom);
		expect(screen.getByText(/command activated locally/)).toBeVisible();
		pick(custom, 'Source', 'Claude');
		type(custom.getByLabelText('Label'), '');
		expect(screen.getByRole('group', { name: 'claude' })).toBeVisible();
	});

	it('says it is testing, then shows the result with its data', async () => {
		let finish!: (value: { version: 1; metrics: [] }) => void;
		vi.mocked(readAiUsage).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		render(<Editor />);
		await test(open('Codex'));
		expect(screen.getByText('Testing…')).toBeVisible();
		await act(async () => finish({ version: 1, metrics: [] }));
		expect(screen.getByText('Valid response · 0 readings')).toBeVisible();
		expect(document.querySelector('pre')).toBeNull();
		press(screen, 'Parsed readings');
		expect(JSON.parse(document.querySelector('pre')!.textContent!)).toEqual({
			version: 1,
			metrics: []
		});
	});

	it('wakes the widgets after a good test and on Refresh now, not after a failure', async () => {
		const wake = vi.fn();
		window.addEventListener('aiusage:refresh', wake);
		render(<Editor />);
		vi.mocked(readAiUsage).mockRejectedValueOnce(new Error('Offline'));
		await test(open('Codex'));
		expect(screen.getByText('Error: Offline')).toBeVisible();
		expect(wake).not.toHaveBeenCalled();
		await test(open('Codex'));
		expect(wake).toHaveBeenCalledTimes(1);
		press(screen, 'Refresh now');
		expect(wake).toHaveBeenCalledTimes(2);
		window.removeEventListener('aiusage:refresh', wake);
	});
});

describe('readings', () => {
	const order = () =>
		within(screen.getByRole('list', { name: 'Codex reading order' }))
			.getAllByRole('listitem')
			.map((item) => within(item).getAllByRole('checkbox')[0].getAttribute('aria-label'));

	it('are ordered per provider, and keep their place while off', () => {
		render(<Editor />);
		const codex = open('Codex');
		press(codex, 'Settings for Codex week');
		press(codex, 'Move Codex week earlier');
		expect(order().slice(0, 2)).toEqual(['Week', 'Session']);
		expect(saved()[1].order[0]).toBe('session');
		press(codex, 'Move Codex week later');
		expect(order().slice(0, 2)).toEqual(['Session', 'Week']);
		fireEvent.click(codex.getByRole('checkbox', { name: 'Week' }));
		expect(codex.getByRole('button', { name: 'Move Codex week earlier' })).toBeDisabled();
		expect(order().slice(0, 2)).toEqual(['Session', 'Week']);
	});

	it('can be renamed, and return to the default name when cleared', () => {
		render(<Editor />);
		press(open('Codex'), 'Settings for Codex week');
		const name = screen.getByLabelText('Codex week label override');
		type(name, 'Weekly budget');
		expect(saved()[0].labels.week).toBe('Weekly budget');
		type(name, '');
		expect(name).toHaveValue('');
	});

	it('take a number once it is in range, and can be cleared while typing', () => {
		render(<Editor />);
		press(open('Codex'), 'Settings for Codex eta');
		const rate = screen.getByLabelText('Rate over (h)');
		for (const partial of ['', '0', '99']) {
			type(rate, partial);
			expect(rate).toHaveDisplayValue(partial);
		}
		expect(changed).not.toHaveBeenCalled();
		type(rate, '0.5');
		expect(saved()[0].settings).toMatchObject({ eta: { rateHours: 0.5 } });
		type(rate, '');
		fireEvent.blur(rate);
		expect(rate).toHaveDisplayValue('0.5');
	});

	it('have their own settings, one open at a time', () => {
		render(<Editor />);
		const codex = open('Codex');
		const settings = (key: string) => {
			press(codex, `Settings for Codex ${key}`);
			return within(screen.getByRole('group', { name: `Codex ${key} settings` }));
		};
		const week = settings('week');
		expect(week.getByRole('combobox', { name: 'Display' })).toHaveTextContent('Left');
		pick(week, 'Display', 'Used');
		fireEvent.click(week.getByLabelText('Show left / used suffix'));
		type(week.getByLabelText('Warn at (%)'), '70');
		type(week.getByLabelText('Critical at (%)'), '90');
		pick(settings('resets'), 'Format', 'Both');
		expect(screen.queryByRole('group', { name: 'Codex week settings' })).toBeNull();
		const graph = settings('graph');
		pick(graph, 'Metric', 'Quota');
		type(graph.getByLabelText('Hours shown'), '48');
		type(settings('eta').getByLabelText('Rate over (h)'), '2');
		expect(settings('tokens').queryByLabelText('Warn at (%)')).toBeNull();
		expect(settings('banked').queryByRole('combobox')).toBeNull();
		expect(saved()[0].settings).toMatchObject({
			week: { remaining: false, showMode: true, warning: 70, critical: 90 },
			resets: { resetDisplay: 'both' },
			graph: { graphMetric: 'quota', graphHours: 48 },
			eta: { rateHours: 2 }
		});
		press(codex, 'Settings for Codex banked');
		expect(screen.queryByRole('group', { name: 'Codex banked settings' })).toBeNull();
	});
});
