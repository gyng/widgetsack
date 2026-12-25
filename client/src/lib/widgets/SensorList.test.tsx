import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import SensorList from './SensorList';
import { LINGER_MS } from './useSensorRowVisibility';
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import type { SensorActivity } from '../core/sensorActivity';

beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));
afterEach(() => vi.unstubAllGlobals());

// SensorList rows subscribe live via useSensor; ingest happens outside React, so wrap in act().
function ingest(hub: TelemetryHub, id: string, value: number | string): void {
	act(() => {
		hub.ingest({
			sensor: id,
			ts_ms: 0,
			value: typeof value === 'number' ? { kind: 'scalar', value } : { kind: 'text', value }
		});
	});
}

describe('SensorList — flat (no filter)', () => {
	it('renders one row per id with its live value, ticking in place', () => {
		const hub = createTelemetryHub();
		const ids = ['mqtt.alpha', 'mqtt.beta'];
		const { container, getByTitle } = render(<SensorList hub={hub} ids={ids} />);
		// Both ids render as rows (title carries the id); value shows the em-dash placeholder until a sample.
		expect(getByTitle('mqtt.alpha')).toBeTruthy();
		expect(getByTitle('mqtt.beta')).toBeTruthy();
		expect(container.querySelectorAll('.st-sensor').length).toBe(2);

		ingest(hub, 'mqtt.alpha', 42);
		// The row's value cell now reflects the ingested sample (integer id → plain number).
		const alphaRow = getByTitle('mqtt.alpha').closest('.st-sensor') as HTMLElement;
		expect(alphaRow.querySelector('.st-sensor-value')?.textContent).toBe('42');
	});

	it('shows an empty stub when there are no ids', () => {
		const hub = createTelemetryHub();
		const { getByText, container } = render(<SensorList hub={hub} ids={[]} />);
		expect(() => getByText('No sensors yet.')).not.toThrow();
		expect(container.querySelector('.st-sensor')).toBeNull();
	});

	it('renders a per-row badge from badgeFor in the ungrouped list', () => {
		const hub = createTelemetryHub();
		const { getByText } = render(
			<SensorList hub={hub} ids={['mqtt.alpha']} badgeFor={() => 'mqtt'} />
		);
		expect(getByText('mqtt').title).toBe('from the mqtt plugin');
	});
});

describe('SensorList — filter box', () => {
	it('shows the total count and filters rows by a case-insensitive substring', () => {
		const hub = createTelemetryHub();
		const ids = ['cpu.total.pct', 'mem.used.pct', 'net.rx'];
		const { container, getByLabelText, getByText, queryByTitle } = render(
			<SensorList hub={hub} ids={ids} filter />
		);
		// Count starts as the full total.
		expect(() => getByText('3 sensors')).not.toThrow();

		fireEvent.change(getByLabelText('Filter sensors'), { target: { value: 'CPU' } });
		expect(queryByTitle('cpu.total.pct')).toBeTruthy();
		expect(queryByTitle('mem.used.pct')).toBeNull();
		expect(container.querySelectorAll('.st-sensor').length).toBe(1);
		// Count switches to "shown / total" while filtered.
		expect(() => getByText('1 / 3 sensors')).not.toThrow();
	});

	it('shows a "no match" stub when the filter excludes everything (ids present)', () => {
		const hub = createTelemetryHub();
		const { getByLabelText, getByText } = render(
			<SensorList hub={hub} ids={['cpu.total.pct']} filter />
		);
		fireEvent.change(getByLabelText('Filter sensors'), { target: { value: 'zzz' } });
		expect(() => getByText('No sensors match.')).not.toThrow();
	});

	it('shows the empty stub (not "no match") when there were never any ids', () => {
		const hub = createTelemetryHub();
		const { getByText } = render(<SensorList hub={hub} ids={[]} filter />);
		expect(() => getByText('No sensors yet.')).not.toThrow();
	});
});

describe('SensorList — grouped', () => {
	const groupFor = (id: string) => (id.startsWith('cpu.') ? 'System' : 'MQTT');

	it('renders a header per group with its id-count, and collapses on click', () => {
		const hub = createTelemetryHub();
		const ids = ['cpu.total.pct', 'mqtt.alpha', 'mqtt.beta'];
		const { container, getByText, getByTitle } = render(
			<SensorList hub={hub} ids={ids} filter groupFor={groupFor} />
		);
		// System group floats to the top; both group headers present.
		expect(() => getByText('System')).not.toThrow();
		expect(() => getByText('MQTT')).not.toThrow();
		// Rows from both groups are visible while expanded.
		expect(getByTitle('cpu.total.pct')).toBeTruthy();
		expect(getByTitle('mqtt.alpha')).toBeTruthy();

		// Collapsing the MQTT group hides its rows but keeps the header.
		const mqttHeader = getByText('MQTT').closest('button') as HTMLButtonElement;
		expect(mqttHeader.getAttribute('aria-expanded')).toBe('true');
		fireEvent.click(mqttHeader);
		expect(mqttHeader.getAttribute('aria-expanded')).toBe('false');
		expect(container.querySelector('[title="mqtt.alpha"]')).toBeNull();
		// The System group is unaffected.
		expect(getByTitle('cpu.total.pct')).toBeTruthy();
	});

	it('re-expands a collapsed group on a second header click (toggle both ways)', () => {
		const hub = createTelemetryHub();
		const { container, getByText, getByTitle } = render(
			<SensorList hub={hub} ids={['mqtt.alpha']} filter groupFor={groupFor} />
		);
		const header = getByText('MQTT').closest('button') as HTMLButtonElement;
		fireEvent.click(header); // collapse
		expect(header.getAttribute('aria-expanded')).toBe('false');
		expect(container.querySelector('[title="mqtt.alpha"]')).toBeNull();
		fireEvent.click(header); // expand again — the toggle's delete arm
		expect(header.getAttribute('aria-expanded')).toBe('true');
		expect(getByTitle('mqtt.alpha')).toBeTruthy();
	});

	it('suppresses per-row badges in grouped mode (the header carries the source)', () => {
		const hub = createTelemetryHub();
		const { queryByText } = render(
			<SensorList
				hub={hub}
				ids={['mqtt.alpha']}
				filter
				groupFor={groupFor}
				badgeFor={() => 'mqtt'}
			/>
		);
		// The MQTT group header exists, but no per-row "mqtt" name.
		expect(queryByText('mqtt')).toBeNull();
	});
});

describe('SensorList — activity', () => {
	const activityFor =
		(map: Record<string, SensorActivity>) =>
		(id: string): SensorActivity | null =>
			map[id] ?? null;

	const referenced: SensorActivity = { active: true, referenced: true, reason: 'used by gauge' };
	const alwaysOn: SensorActivity = {
		active: true,
		referenced: false,
		reason: 'always sampled (a cheap system sensor)'
	};
	const studioOnly: SensorActivity = {
		active: false,
		referenced: false,
		reason: 'stops when the studio closes'
	};

	const map = { 'a.ref': referenced, 'b.on': alwaysOn, 'c.studio': studioOnly };

	it('says per row what happens after the studio closes, with the reason as a tooltip', () => {
		const { getByTitle } = render(
			<SensorList
				hub={createTelemetryHub()}
				ids={Object.keys(map)}
				activityFor={activityFor(map)}
			/>
		);
		expect(getByTitle('a.ref')).toHaveTextContent('In use');
		expect(getByTitle('b.on')).toHaveTextContent('Always on');
		expect(getByTitle('c.studio')).toHaveTextContent('On demand');
		expect(getByTitle('c.studio: stops when the studio closes')).toBeTruthy();
	});

	it('sums up the states in one line in filter mode', () => {
		const { getByText } = render(
			<SensorList
				hub={createTelemetryHub()}
				ids={Object.keys(map)}
				filter
				activityFor={activityFor(map)}
			/>
		);
		expect(getByText('3 sensors · 1 in use · 1 always on · 1 on demand')).toBeTruthy();
	});
});

it('releases rows filtered out or collapsed, retaining other consumers', () => {
	const hub = createTelemetryHub();
	const off = hub.sensor('recyclebin.items').subscribe(() => {});
	const view = render(
		<SensorList hub={hub} ids={['recyclebin.items', 'gpu.util']} filter groupFor={() => 'System'} />
	);
	expect(hub.activeSensorIds().sort()).toEqual(['gpu.util', 'recyclebin.items']);
	fireEvent.change(view.getByLabelText('Filter sensors'), { target: { value: 'gpu' } });
	expect(hub.activeSensorIds().sort()).toEqual(['gpu.util', 'recyclebin.items']);
	fireEvent.click(view.getByText('System').closest('button')!);
	expect(hub.activeSensorIds()).toEqual(['recyclebin.items']);
	off();
	view.unmount();
	expect(hub.activeSensorIds()).toEqual([]);
});

it('samples only intersecting rows and disconnects observers on disposal', () => {
	const entries: {
		callback: IntersectionObserverCallback;
		observer: IntersectionObserver;
		node?: Element;
	}[] = [];
	const disconnect = vi.fn();
	class Observer {
		entry: (typeof entries)[number];
		constructor(callback: IntersectionObserverCallback) {
			this.entry = { callback, observer: this as unknown as IntersectionObserver };
			entries.push(this.entry);
		}
		observe(node: Element) {
			this.entry.node = node;
		}
		disconnect() {
			disconnect();
		}
	}
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', Observer);
	const hub = createTelemetryHub();
	const view = render(<SensorList hub={hub} ids={['recyclebin.items', 'gpu.util']} />);
	expect(hub.activeSensorIds()).toEqual([]);
	const signal = (index: number, visible: boolean) =>
		act(() =>
			entries[index].callback(
				[{ isIntersecting: visible, target: entries[index].node! } as IntersectionObserverEntry],
				entries[index].observer
			)
		);
	signal(0, true);
	expect(hub.activeSensorIds()).toEqual(['recyclebin.items']);
	ingest(hub, 'recyclebin.items', 4);
	expect(view.getByTitle('recyclebin.items').querySelector('.st-sensor-value')?.textContent).toBe(
		'4'
	);
	signal(0, false);
	signal(1, true);
	// Scrolling back soon starts nothing again: it was never let go.
	expect(hub.activeSensorIds()).toEqual(['recyclebin.items', 'gpu.util']);
	act(() => vi.advanceTimersByTime(LINGER_MS - 1));
	signal(0, true);
	act(() => vi.advanceTimersByTime(LINGER_MS));
	expect(hub.activeSensorIds()).toEqual(['recyclebin.items', 'gpu.util']);
	signal(0, false);
	act(() => vi.advanceTimersByTime(LINGER_MS));
	expect(hub.activeSensorIds()).toEqual(['gpu.util']);
	// What it was found to be is still there, instead of being read once more.
	const value = (id: string) => view.getByTitle(id).querySelector('.st-sensor-value')?.textContent;
	expect(value('gpu.util')).toBe('No value');
	signal(1, false);
	act(() => vi.advanceTimersByTime(LINGER_MS));
	expect(hub.activeSensorIds()).toEqual([]);
	signal(1, true);
	expect(value('gpu.util')).toBe('No value');
	view.unmount();
	expect(hub.activeSensorIds()).toEqual([]);
	expect(disconnect).toHaveBeenCalledTimes(2);
	signal(0, true);
	expect(hub.activeSensorIds()).toEqual([]);
	vi.useRealTimers();
});

it('says that a sensor is being read, then why it has no value', () => {
	vi.useFakeTimers();
	const hub = createTelemetryHub();
	const { container } = render(<SensorList hub={hub} ids={['gpu.fan', 'ai.claude.week']} />);
	const shown = () => [...container.querySelectorAll('.st-sensor-value')].map((e) => e.textContent);
	expect(shown()).toEqual(['Reading…', 'Reading…']);
	ingest(hub, 'ai.claude.status', 'Open Claude Code to renew it.');
	act(() => vi.advanceTimersByTime(5000));
	expect(shown()).toEqual(['No value', 'Open Claude Code to renew it.']);
	ingest(hub, 'ai.claude.week', 41);
	expect(shown()[1]).toBe('41%');
	ingest(hub, 'ai.claude.week', ''); // cleared once too old
	expect(shown()[1]).toBe('Open Claude Code to renew it.');
	vi.useRealTimers();
});
