import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import Rss from './Rss';
import { TelemetryHubContext } from '../telemetryContext';
import { createTelemetryHub, type TelemetryHub } from '../../core/telemetry';

afterEach(cleanup);

const withHub = (hub: TelemetryHub | null, node: React.ReactNode) =>
	render(<TelemetryHubContext.Provider value={hub}>{node}</TelemetryHubContext.Provider>);

const feed = (hub: TelemetryHub, value: unknown): void =>
	act(() => hub.ingest({ sensor: 'rss.list', ts_ms: Date.now(), value: { kind: 'json', value } }));

describe('Rss', () => {
	it('shows the empty state before any headlines arrive', () => {
		const { container } = withHub(createTelemetryHub(), <Rss title="News" />);
		expect(container.querySelector('[data-part="empty"]')?.textContent).toBe(
			'Add a feed in Plugins → RSS.'
		);
		// The title still renders above the empty placeholder.
		expect(container.querySelector('.rss-title')?.textContent).toBe('News');
	});

	it('renders no header when no title is given', () => {
		const { container } = withHub(createTelemetryHub(), <Rss />);
		expect(container.querySelector('.rss-head')).toBeNull();
	});

	it('renders headline titles from the rss.list json sensor', () => {
		const hub = createTelemetryHub();
		const { container } = withHub(hub, <Rss />);
		feed(hub, [
			{ title: 'First', link: 'https://a' },
			{ title: 'Second', link: '' }
		]);
		const rows = container.querySelectorAll('.rss-item');
		expect(Array.from(rows).map((r) => r.textContent)).toEqual(['First', 'Second']);
		// link falls back to the title in the tooltip when absent.
		expect(rows[0].getAttribute('title')).toBe('https://a');
		expect(rows[1].getAttribute('title')).toBe('Second');
	});

	it('opens the page of a headline', () => {
		const hub = createTelemetryHub();
		const onControl = vi.fn();
		const { getByRole } = withHub(hub, <Rss onControl={onControl} />);
		feed(hub, [
			{ title: 'First', link: 'https://a' },
			{ title: 'No page', link: '' }
		]);
		fireEvent.click(getByRole('button'));
		expect(onControl).toHaveBeenCalledWith({
			domain: 'open',
			service: 'link',
			data: { target: 'https://a' }
		});
	});

	it('says there are none when the feed is empty', () => {
		const hub = createTelemetryHub();
		const { container } = withHub(hub, <Rss maxRows={0} />);
		act(() =>
			hub.ingest({ sensor: 'rss.status', ts_ms: 1, value: { kind: 'text', value: 'connected' } })
		);
		expect(container.querySelector('.rss-empty')?.textContent).toBe('No headlines yet');
		feed(hub, [{ title: 'Hidden' }]);
		expect(container.querySelector('.rss-empty')?.textContent).toBe('No headlines yet');
	});

	it('only re-renders on an actual change (same payload keeps the same rows)', () => {
		const hub = createTelemetryHub();
		const { container } = withHub(hub, <Rss />);
		feed(hub, [{ title: 'x' }]);
		const firstLi = container.querySelector('.rss-row');
		feed(hub, [{ title: 'x' }]); // identical signature → no state change
		expect(container.querySelector('.rss-row')).toBe(firstLi);
	});

	it('passes a per-instance color as the --rss-accent CSS variable', () => {
		const { container } = withHub(createTelemetryHub(), <Rss color="rgb(9, 8, 7)" />);
		const root = container.querySelector('.np-rss') as HTMLElement;
		expect(root.style.getPropertyValue('--rss-accent')).toBe('rgb(9, 8, 7)');
	});

	it('renders nothing from the hub when there is no provider (hub is null)', () => {
		const { container } = withHub(null, <Rss />);
		// The effect early-returns; the empty placeholder is shown.
		expect(container.querySelector('[data-part="empty"]')).toBeTruthy();
	});
});
