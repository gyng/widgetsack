import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';

// The Settings item's update badge mirrors the background update check (lib/appUpdate.ts). Mock
// the adapter with a real external store so a test can flip the badge on without Tauri.
vi.mock('../appUpdate', async () => {
	const { createStore, useStore } = await import('../../stores/createStore');
	const appUpdateStore = createStore<import('../core/updateNotice').AppUpdate | null>(null);
	return { appUpdateStore, useAppUpdate: () => useStore(appUpdateStore) };
});

import NavRail from './NavRail';
import { SECTIONS } from './canvas/studioSections';
import { appUpdateStore } from '../appUpdate';

beforeEach(() => appUpdateStore.set(null));

// NavRail is a presentational molecule: it renders one text tab per studio section and reports clicks via onSelect. The title /
// aria-label / aria-current attribute logic is the interesting surface — drive it through the real
// SECTIONS data so the test tracks the rail.

const noop = () => undefined;

describe('NavRail', () => {
	it('renders one tab per section, main sections first and Settings last', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);
		const ids = [...container.querySelectorAll<HTMLElement>('button.nav-item')].map(
			(b) => b.dataset.section
		);
		expect(ids).toEqual(SECTIONS.map((s) => s.id));
		expect(ids.at(-1)).toBe('settings');
	});

	it('marks only the active section with the active class and aria-current=page', () => {
		const { container } = render(<NavRail active="themes" onSelect={noop} />);
		const active = container.querySelector('button[data-section="themes"]')!;
		expect(active.classList.contains('active')).toBe(true);
		expect(active.getAttribute('aria-current')).toBe('page');

		const other = container.querySelector('button[data-section="layouts"]')!;
		expect(other.classList.contains('active')).toBe(false);
		expect(other.getAttribute('aria-current')).toBeNull();
	});

	it('fires onSelect with the section id on click', () => {
		const onSelect = vi.fn();
		const { container } = render(<NavRail active="layouts" onSelect={onSelect} />);
		fireEvent.click(container.querySelector('button[data-section="sensors"]')!);
		expect(onSelect).toHaveBeenCalledWith('sensors');
	});

	it('sets a title only when the full label differs from the short label, else omits it', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);

		// widget-designer: label "Widget designer" !== short "Custom" → title is the full label.
		const custom = container.querySelector('button[data-section="widget-designer"]')!;
		expect(custom.getAttribute('title')).toBe('Widget builder');

		// sensors: label "Sensors" === short "Sensors" and not a stub → no redundant title.
		const sensors = container.querySelector('button[data-section="sensors"]')!;
		expect(sensors.getAttribute('title')).toBeNull();

		// sacks: the section's own explanatory title wins over the label-vs-short rule.
		const share = container.querySelector('button[data-section="sacks"]')!;
		expect(share.getAttribute('title')).toBe('Sacks — export/import');
		expect(share.getAttribute('aria-label')).toBe('Share');
	});

	it('always exposes the full label as the accessible name via aria-label', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);
		const sensors = container.querySelector('button[data-section="sensors"]')!;
		expect(sensors.getAttribute('aria-label')).toBe('Sensors');
		const custom = container.querySelector('button[data-section="widget-designer"]')!;
		expect(custom.getAttribute('aria-label')).toBe('Widget builder');
		// the visible short label still differs from the accessible name
		expect(custom.querySelector('.nav-short')!.textContent).toBe('Build');
	});

	it('does not annotate the (non-stub) real sections with "(coming soon)"', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);
		for (const s of SECTIONS) {
			const btn = container.querySelector(`button[data-section="${s.id}"]`)!;
			expect(btn.getAttribute('aria-label')).not.toContain('(coming soon)');
		}
	});

	it('shows the short label as plain text, with no icon', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);
		const layout = container.querySelector('button[data-section="layouts"]')!;
		expect(layout.textContent).toBe('Layout');
		expect(layout.querySelector('svg')).toBeNull();
	});
});

describe('NavRail — update badge', () => {
	it('badges the Settings item with the new version only when an update is known', () => {
		const { container } = render(<NavRail active="layouts" onSelect={noop} />);
		expect(container.querySelector('.nav-badge')).toBeNull();
		act(() =>
			appUpdateStore.set({
				current: '0.0.55',
				latest: '0.0.56',
				url: 'https://github.com/gyng/widgetsack/releases/tag/v0.0.56',
				updateAvailable: true
			})
		);
		const badge = container.querySelector('button[data-section="settings"] .nav-badge')!;
		expect(badge.textContent).toBe('v0.0.56');
		expect(badge.getAttribute('title')).toContain('Update available: v0.0.56');
		// Only the Settings item carries it.
		expect(container.querySelectorAll('.nav-badge').length).toBe(1);
		// An up-to-date result clears it again.
		act(() =>
			appUpdateStore.set({ current: '0.0.55', latest: '0.0.55', url: '', updateAvailable: false })
		);
		expect(container.querySelector('.nav-badge')).toBeNull();
	});
});

// SECTIONS today has no stub:true entry, so the "(coming soon)" arm (NavRail lines 23-24) is only
// reachable for a future stub section. Drive that branch through the real component by mocking the
// studioSections data to include a stub, re-importing NavRail under the mock.
describe('NavRail — stub section ("coming soon" arm)', () => {
	afterEach(() => vi.resetModules());

	it('suffixes a stub section with "(coming soon)" in both title and aria-label', async () => {
		vi.resetModules();
		vi.doMock('./canvas/studioSections', () => ({
			SECTIONS: [
				{ id: 'layouts', label: 'Layouts', short: 'Layout', group: 'main' },
				{
					id: 'future',
					label: 'Future thing',
					short: 'Future',
					group: 'main',
					stub: true
				}
			]
		}));
		const { default: NavRailMocked } = await import('./NavRail');
		const { render: renderMocked } = await import('@testing-library/react');
		const { container } = renderMocked(<NavRailMocked active="layouts" onSelect={noop} />);

		const stub = container.querySelector('button[data-section="future"]')!;
		// label "Future thing" !== short "Future" AND stub:true → both pieces appended
		expect(stub.getAttribute('title')).toBe('Future thing (coming soon)');
		expect(stub.getAttribute('aria-label')).toBe('Future thing (coming soon)');
	});
});
