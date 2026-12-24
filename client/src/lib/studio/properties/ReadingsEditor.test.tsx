import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MAX_READINGS, type ReadingRow } from '../../core/readings';
import { createTelemetryHub } from '../../core/telemetry';
import { initFormulaEngine } from '../../formula/engine';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import ReadingsEditor from './ReadingsEditor';

const changed = vi.fn<(rows: ReadingRow[], typed?: boolean) => void>();
const options = ['cpu.total', 'net.down', 'mem.used'].map((id) => ({ value: id, label: id }));
const START: ReadingRow[] = [
	{ id: 'a', show: 'bar', sensor: 'cpu.total' },
	{ id: 'b', show: 'graph', sensor: 'net.down', label: 'Down' },
	{ id: 'c', show: 'cores' }
];

function Editor({ initial = START }: { initial?: ReadingRow[] }) {
	const [rows, setRows] = useState(initial);
	return (
		<ReadingsEditor
			value={rows}
			options={options}
			onChange={(next, typed) => {
				changed(next, typed);
				setRows(next);
			}}
		/>
	);
}
const rows = () => changed.mock.lastCall![0];
const item = (name: RegExp) =>
	within(screen.getByRole('list', { name: 'Readings' })).getByRole('button', { name });
const pick = (field: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: field }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};
const type = (field: string, value: string) =>
	fireEvent.input(screen.getByLabelText(field), { target: { value } });

const color = (value: string) => {
	fireEvent.change(screen.getByLabelText('Reading color'), { target: { value } });
	fireEvent.blur(screen.getByLabelText('Reading color'));
};

beforeEach(() => changed.mockClear());

it('lists each reading with what it reads now', async () => {
	await initFormulaEngine();
	const hub = createTelemetryHub();
	render(
		<TelemetryHubContext value={hub}>
			<Editor initial={[...START, { id: 'd', show: 'number', formula: 'cpu.total / 2' }]} />
		</TelemetryHubContext>
	);
	expect(item(/^CPU —/)).toHaveAttribute('aria-expanded', 'false');
	act(() => hub.ingest({ sensor: 'cpu.total', ts_ms: 1, value: { kind: 'scalar', value: 40 } }));
	expect(item(/^CPU 40%/)).toBeVisible();
	await waitFor(() => expect(item(/^cpu.total \/ 2 20/)).toBeVisible());
	expect(item(/^CPU cores/)).toBeVisible();
});

it('changes one reading at a time', () => {
	render(<Editor />);
	fireEvent.click(item(/^CPU —/));
	type('Warn at', '80');
	expect(rows()[0]).toEqual({ ...START[0], warn: 80 });
	expect(changed.mock.lastCall![1]).toBe(true);
	fireEvent.click(screen.getByRole('checkbox', { name: 'Warn below' }));
	expect(rows()[0].below).toBe(true);
	fireEvent.click(screen.getByRole('checkbox', { name: 'Warn below' }));
	type('Warn at', '');
	expect(rows()[0]).toEqual(START[0]);
	type('Alert at', '90');
	expect(screen.getByRole('checkbox', { name: 'Warn below' })).not.toBeChecked();
	type('Highest', '50');
	type('Reading label', 'Load');
	type('Reading unit', 'x');
	pick('Reading format', 'Whole number');
	color('red');
	expect(rows()[0]).toEqual({
		...START[0],
		alert: 90,
		max: 50,
		label: 'Load',
		unit: 'x',
		format: 'integer',
		color: 'red'
	});
	type('Reading label', '');
	color('');
	pick('Reading format', 'Automatic');
	expect(Object.keys(rows()[0]).sort()).toEqual(['alert', 'id', 'max', 'sensor', 'show', 'unit']);
	pick('Show as', 'Number');
	expect(screen.queryByLabelText('Highest')).toBeNull();

	// Opening another row closes this one; a core chart has nothing to read.
	fireEvent.click(item(/^CPU cores/));
	expect(screen.queryByLabelText('Reading label')).toBeNull();
	fireEvent.click(item(/^CPU cores/));
	expect(screen.queryByLabelText('Show as')).toBeNull();
});

it('reads another sensor, or a formula, which cannot be graphed', () => {
	render(<Editor />);
	fireEvent.click(item(/^Down/));
	pick('Reading sensor', 'mem.used');
	expect(rows()[1].sensor).toBe('mem.used');
	fireEvent.click(screen.getByRole('button', { name: 'Formula for reading' }));
	type('Formula', 'mem.used * 2');
	expect(rows()[1]).toMatchObject({ formula: 'mem.used * 2', show: 'bar' });
	fireEvent.click(screen.getByRole('combobox', { name: 'Show as' }));
	expect(screen.queryByText('Graph', { selector: '.np-select-opt-label' })).toBeNull();
	const sensor = screen.getByRole('combobox', { name: 'Reading sensor' });
	fireEvent.change(sensor, { target: { value: ' ' } });
	fireEvent.blur(sensor);
	expect(rows()[1].sensor).toBeUndefined();
});

it('adds a sensor, core charts or a blank reading, and opens it', () => {
	render(<Editor initial={[]} />);
	expect(screen.getByText('No readings yet. Add one below.')).toBeVisible();
	pick('Add a reading', 'net.down');
	expect(rows()).toEqual([{ id: 'row1', sensor: 'net.down', show: 'graph' }]);
	expect(item(/^Download/)).toHaveAttribute('aria-expanded', 'true');
	pick('Add a reading', 'CPU threads');
	pick('Add a reading', 'CPU cores');
	pick('Add a reading', 'Blank reading');
	expect(rows().slice(1)).toEqual([
		{ id: 'row2', show: 'threads' },
		{ id: 'row3', show: 'cores' },
		{ id: 'row4', show: 'number' }
	]);
	expect(item(/^New reading —/)).toHaveAttribute('aria-expanded', 'true');
});

it('stops at the most readings a widget can have', () => {
	const full = Array.from({ length: MAX_READINGS }, (_, i) => ({ ...START[0], id: `r${i}` }));
	render(<Editor initial={full} />);
	expect(screen.getByRole('combobox', { name: 'Add a reading' })).toBeDisabled();
});

it('reorders with buttons or by dragging, and removes', () => {
	const { container } = render(<Editor />);
	const order = () =>
		rows()
			.map(({ id }) => id)
			.join('');
	const line = (i: number) => container.querySelectorAll('.st-readings > li')[i];
	fireEvent.click(item(/^Down/));
	fireEvent.click(screen.getByRole('button', { name: 'Move reading down' }));
	expect(order()).toBe('acb');
	fireEvent.click(screen.getByRole('button', { name: 'Move reading up' }));
	expect(order()).toBe('abc');

	changed.mockClear();
	fireEvent.dragOver(line(0)); // something else dragged across the list
	fireEvent.drop(line(0));
	expect(line(0)).not.toHaveAttribute('data-drop');
	fireEvent.dragStart(item(/^CPU —/));
	fireEvent.dragOver(line(0));
	expect(line(0)).not.toHaveAttribute('data-drop');
	fireEvent.drop(line(0)); // dropped on itself
	expect(changed).not.toHaveBeenCalled();
	fireEvent.dragStart(item(/^CPU —/));
	fireEvent.dragOver(line(2));
	expect(line(2)).toHaveAttribute('data-drop', 'after');
	fireEvent.drop(line(2));
	expect(order()).toBe('bca');
	fireEvent.dragStart(item(/^CPU —/));
	fireEvent.dragOver(line(0));
	expect(line(0)).toHaveAttribute('data-drop', 'before');
	fireEvent.dragEnd(item(/^CPU —/));
	expect(line(0)).not.toHaveAttribute('data-drop');

	fireEvent.click(screen.getByRole('button', { name: 'Remove reading' }));
	expect(order()).toBe('ca');
});
