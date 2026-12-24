import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { MonitorLayout } from '../../core/layoutTree';
import type { LayoutOp } from '../ops';

// Mock the outer-ring Tauri file bridge, to verify the section's file listing and the ops it sends.
const listWallpapers = vi.fn();
vi.mock('../../bridge/wallpapers', () => ({
	listWallpapers: () => listWallpapers()
}));

import { useBackground } from './useBackground';

const monitor = (over: Partial<MonitorLayout> = {}): MonitorLayout =>
	({ root: {}, floating: [], ...over }) as MonitorLayout;

beforeEach(() => {
	listWallpapers.mockResolvedValue(['a.png', 'b.mp4']);
});
afterEach(() => vi.clearAllMocks());

describe('useBackground', () => {
	it('exposes the monitor background spec', () => {
		const m = monitor({ background: { kind: 'color', src: '#123' } });
		const { result } = renderHook(() =>
			useBackground({ navSection: 'layouts', monitor: m, handleOp: vi.fn() })
		);
		expect(result.current.bg).toEqual({ kind: 'color', src: '#123' });
	});

	it('lists the wallpapers/ folder only when the Background section is open', async () => {
		const { result, rerender } = renderHook(
			(props: { section: string }) =>
				useBackground({
					navSection: props.section as never,
					monitor: monitor(),
					handleOp: vi.fn()
				}),
			{ initialProps: { section: 'widgets' } }
		);
		expect(listWallpapers).not.toHaveBeenCalled(); // wrong section
		rerender({ section: 'background' });
		await waitFor(() => expect(result.current.wallpaperFiles).toEqual(['a.png', 'b.mp4']));

		// refreshWallpapers re-reads the folder on demand.
		listWallpapers.mockResolvedValue(['only.png']);
		await act(async () => {
			await result.current.refreshWallpapers();
		});
		await waitFor(() => expect(result.current.wallpaperFiles).toEqual(['only.png']));
	});

	it('patchBg merges into the existing spec via setBackground', () => {
		const handleOp = vi.fn<(op: LayoutOp) => void>();
		const m = monitor({ background: { kind: 'image', src: 'wall.png' } });
		const { result } = renderHook(() =>
			useBackground({ navSection: 'layouts', monitor: m, handleOp })
		);
		act(() => result.current.patchBg({ opacity: 0.5 }));
		expect(handleOp).toHaveBeenCalledWith({
			op: 'setBackground',
			spec: { kind: 'image', src: 'wall.png', opacity: 0.5 },
			burst: 'opacity'
		});
	});

	it('patchBg starts from a default color base when there is no background yet', () => {
		const handleOp = vi.fn<(op: LayoutOp) => void>();
		const { result } = renderHook(() =>
			useBackground({ navSection: 'layouts', monitor: monitor(), handleOp })
		);
		act(() => result.current.patchBg({ src: '#abc' }));
		expect(handleOp).toHaveBeenCalledWith({
			op: 'setBackground',
			spec: { kind: 'color', src: '#abc' },
			burst: 'src'
		});
	});

	it('setBgKind keeps src when the kind is unchanged, else resets it', () => {
		const handleOp = vi.fn<(op: LayoutOp) => void>();
		const m = monitor({ background: { kind: 'image', src: 'wall.png' } });
		const { result } = renderHook(() =>
			useBackground({ navSection: 'layouts', monitor: m, handleOp })
		);
		act(() => result.current.setBgKind('image')); // same kind → keep src
		expect(handleOp).toHaveBeenLastCalledWith({
			op: 'setBackground',
			spec: { kind: 'image', src: 'wall.png' }
		});
		act(() => result.current.setBgKind('color')); // different kind → reset src
		expect(handleOp).toHaveBeenLastCalledWith({
			op: 'setBackground',
			spec: { kind: 'color', src: '' }
		});
	});

	it('clearBg dispatches setBackground with an undefined spec', () => {
		const handleOp = vi.fn<(op: LayoutOp) => void>();
		const { result } = renderHook(() =>
			useBackground({ navSection: 'layouts', monitor: monitor(), handleOp })
		);
		act(() => result.current.clearBg());
		expect(handleOp).toHaveBeenCalledWith({ op: 'setBackground', spec: undefined });
	});
});
