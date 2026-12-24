import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { loadMenuBarConfig, openStudioFromMenuBar, startAllSources, stopSources, onAppQuitting } =
	vi.hoisted(() => {
		const stopSources = vi.fn();
		return {
			loadMenuBarConfig: vi.fn(),
			openStudioFromMenuBar: vi.fn(async () => undefined),
			stopSources,
			startAllSources: vi.fn(async () => stopSources),
			onAppQuitting: vi.fn(async (flush: () => Promise<unknown>) => {
				await flush();
				return () => undefined;
			})
		};
	});
vi.mock('../bridge/menubar', () => ({ loadMenuBarConfig, openStudioFromMenuBar }));
vi.mock('../bridge/appQuit', () => ({ onAppQuitting }));
vi.mock('../telemetry/source', () => ({}));
vi.mock('./plugins', () => ({ registerBuiltinPlugins: vi.fn() }));
vi.mock('../core/plugin', async (original) => ({
	...(await original<typeof import('../core/plugin')>()),
	startAllSources
}));

import { DEFAULT_MENU_BAR_LOOK } from '../core/menuBar';
import type { MeterProps } from './meterProps';
import { registerPlugin } from './plugin';
import MenuBarPanel from './MenuBarPanel';

const config = {
	enabled: true,
	items: [],
	widgets: [{ type: 'text', height: 40, config: { text: 'hello' } }],
	look: DEFAULT_MENU_BAR_LOOK
};
let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => {
	visibility = next;
	document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
	visibility = 'visible';
	vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
	loadMenuBarConfig.mockReset().mockResolvedValue(config);
	stopSources.mockClear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('MenuBarPanel', () => {
	it('mounts its widgets only while the panel is showing', async () => {
		const { container } = render(<MenuBarPanel />);
		await act(async () => {});
		expect(container.querySelectorAll('.mb-slot')).toHaveLength(1);
		await act(async () => setVisibility('hidden'));
		expect(container.querySelectorAll('.mb-slot')).toHaveLength(0);
		await act(async () => setVisibility('visible'));
		expect(container.querySelectorAll('.mb-slot')).toHaveLength(1);
		expect(loadMenuBarConfig).toHaveBeenCalledTimes(2); // edits apply on the next opening
	});

	it('gives its widgets the default look, after the base tokens', async () => {
		const { container } = render(<MenuBarPanel />);
		await act(async () => {});
		const css = container.querySelector('style')?.textContent ?? '';
		expect(css.lastIndexOf("--np-font: 'Geist'")).toBeGreaterThan(css.indexOf('--np-font:'));
	});

	it('gives Now Playing its own look, and passes its buttons on', async () => {
		const play = vi.fn();
		registerPlugin({
			id: 'panel-test',
			name: 'Test',
			widgets: [
				{
					meta: {
						type: 'panelbutton',
						label: 'B',
						defaultSize: { w: 1, h: 1 },
						defaultCss: '.go { color: red; }'
					},
					component: ({ onControl }: MeterProps) => (
						<button onClick={() => onControl?.({ domain: 'media', service: 'next' })}>Next</button>
					)
				}
			],
			actions: [{ domain: 'media', dispatch: play }]
		});
		loadMenuBarConfig.mockResolvedValue({
			...config,
			widgets: [{ type: 'panelbutton', height: 40, config: {} }]
		});
		const { container } = render(<MenuBarPanel />);
		await act(async () => {});
		expect(container.querySelector('style')?.textContent).toContain(
			'[data-w="menubar-0"] {\n.go { color: red; }'
		);
		fireEvent.click(screen.getByRole('button', { name: 'Next' }));
		expect(play).toHaveBeenCalledWith(
			expect.objectContaining({ service: 'next' }),
			expect.anything()
		);
	});

	it('wears a theme, with its background, when one is chosen', async () => {
		loadMenuBarConfig.mockResolvedValue({
			...config,
			look: { ...DEFAULT_MENU_BAR_LOOK, theme: 'builtin:nord' }
		});
		const { container } = render(<MenuBarPanel />);
		await act(async () => {});
		expect(container.querySelector('.menubar-panel')).toHaveAttribute('data-themed');
		expect(container.querySelector('style')?.textContent).toContain('--ui-bg');
	});

	it('ignores a menu bar that loads after the panel closed', async () => {
		let answer: (value: typeof config) => void = () => undefined;
		loadMenuBarConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		const { container } = render(<MenuBarPanel />);
		loadMenuBarConfig.mockResolvedValue({ ...config, widgets: [] });
		await act(async () => setVisibility('hidden'));
		await act(async () => answer(config));
		await act(async () => setVisibility('visible'));
		expect(container.querySelectorAll('.mb-slot')).toHaveLength(0);
	});

	it('opens the studio, and releases its sources on unmount', async () => {
		const { unmount } = render(<MenuBarPanel />);
		await act(async () => {});
		fireEvent.click(screen.getByRole('button', { name: 'Open studio' }));
		expect(openStudioFromMenuBar).toHaveBeenCalledOnce();
		unmount();
		expect(stopSources).toHaveBeenCalledOnce();
	});

	it('stays usable when the config or the sources fail', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		loadMenuBarConfig.mockRejectedValue(new Error('no config'));
		startAllSources.mockRejectedValueOnce(new Error('no sources'));
		stopSources.mockImplementationOnce(() => {
			throw new Error('stop failed');
		});
		const first = render(<MenuBarPanel />);
		await act(async () => {});
		expect(screen.getByRole('button', { name: 'Open studio' })).toBeInTheDocument();
		first.unmount();
		const second = render(<MenuBarPanel />);
		await act(async () => {});
		second.unmount();
		expect(warn).toHaveBeenCalledWith('menu bar sources failed', expect.any(Error));
		expect(warn).toHaveBeenCalledWith('menubar_config failed', expect.any(Error));
		expect(warn).toHaveBeenCalledWith('menu bar cleanup failed', expect.any(Error));
	});
});
