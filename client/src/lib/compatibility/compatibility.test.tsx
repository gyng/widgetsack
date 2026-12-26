import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { decodeLayoutDocument } from '../core/layoutDocument';
import type { Leaf, WidgetInstance } from '../core/layoutTree';
import { mergeLibrary, unpackSack } from '../core/sack';
import { resolveGroup } from '../core/solve';
import { collectSensorRefs } from '../core/sensorActivity';
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import { registerBuiltinPlugins } from '../widgets/plugins';
import { TelemetryHubContext } from '../widgets/telemetryContext';
import WidgetHost from '../widgets/WidgetHost';
import saved from './v0.0.74.widgets.json';
import sack from './v0.0.74.sack.json';
import hooks from './v0.0.74.hooks.json';

registerBuiltinPlugins();

const READINGS: Record<string, number | string> = {
	'llm.status': 'unconfigured',
	'cpu.total': 40,
	'cpu.core.0': 10,
	'cpu.core.1': 20,
	'mem.used': 50,
	'gpu.util': 30,
	'gpu.vram': 20,
	'gpu.temp': 60,
	'gpu.name': 'GPU',
	'battery.percent': 80,
	'battery.state': 'discharging',
	'battery.time': 3600,
	'disk.c.used.pct': 50,
	'disk.c.used': 5e10,
	'disk.c.total': 1e11,
	'net.down': 1000,
	'net.up': 10
};

function feed(hub: TelemetryHub) {
	for (let second = 1; second < 4; second++)
		for (const [sensor, value] of Object.entries(READINGS))
			hub.ingest({
				sensor,
				ts_ms: Date.now() + second * 1000,
				value: typeof value === 'number' ? { kind: 'scalar', value } : { kind: 'text', value }
			});
}

// The names were recorded without a provider; these can't be drawn that way.
const NEEDS_HUB = new Set(['aichat', 'assistant', 'transcribe']);

async function draw(instance: WidgetInstance) {
	const hub = createTelemetryHub();
	feed(hub);
	const { container } = render(
		<TelemetryHubContext.Provider value={NEEDS_HUB.has(instance.type) ? hub : null}>
			<WidgetHost hub={hub} instance={instance} editMode={false} />
		</TelemetryHubContext.Provider>
	);
	await act(async () => {
		feed(hub);
		await vi.advanceTimersByTimeAsync(5100);
	});
	return container;
}

const widgets = saved.monitors.default.floating.map((leaf) => leaf.unit as WidgetInstance);

describe('files saved by v0.0.74', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 8, 12));
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('loads a layout without changing or dropping anything', () => {
		const document = decodeLayoutDocument(JSON.stringify(saved));
		expect(document).toMatchObject({
			kind: 'valid',
			theme: saved.theme,
			tokens: saved.tokens,
			library: saved.library,
			droppedMonitors: [],
			droppedDefinitions: []
		});
		const layout = document.kind === 'valid' ? document.layout : null;
		expect(layout?.monitors.default.floating).toEqual(saved.monitors.default.floating);
	});

	it.each(widgets.map((widget) => [widget.type, widget] as const))(
		'draws %s with the names custom CSS uses',
		async (type, widget) => {
			const container = await draw(widget);
			expect(container.querySelector('.missing')).toBeNull();
			const lost = hooks[type as keyof typeof hooks].filter(
				(name) => !container.querySelector(name)
			);
			expect(lost).toEqual([]);
		}
	);

	it('imports a shared bundle, with its theme and its option', () => {
		const opened = unpackSack(JSON.stringify(sack));
		expect(opened).toMatchObject({ theme: sack.theme, tokens: sack.tokens });
		const { library } = mergeLibrary(undefined, opened!.library!.defs);
		expect(library.defs).toHaveLength(1);
		const [def] = library.defs;
		expect(def.css).toContain('.np-gauge .label');
		const group = resolveGroup(
			{
				id: 'g',
				kind: 'group',
				def: def.id,
				size: def.size,
				params: { title: 'Load' },
				child: def.child
			},
			library
		);
		const [, gauge] = (group.child as unknown as { children: Leaf[] }).children;
		expect((gauge.unit as WidgetInstance).config.label).toBe('Load');
	});

	it('samples the same sensors for a bound widget', () => {
		const document = decodeLayoutDocument(JSON.stringify(saved));
		const layout = document.kind === 'valid' ? document.layout.monitors.default : null;
		const refs = collectSensorRefs([{ key: 'default', layout: layout! }]);
		for (const { id, sensor } of widgets.filter((widget) => widget.sensor))
			expect(refs.get(sensor!)?.some((ref) => ref.widgetId === id)).toBe(true);
	});
});
