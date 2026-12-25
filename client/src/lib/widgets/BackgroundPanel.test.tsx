import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// The only module call the panel makes itself is the stateless open-folder helper — mock the Tauri
// adapter so a click is observable without a backend.
vi.mock('../overlay', () => ({ openWallpapersDir: vi.fn() }));

import BackgroundPanel from './BackgroundPanel';
import { openWallpapersDir } from '../overlay';
import type { BackgroundKind, BackgroundSpec } from '../core/layoutTree';
import type { AutoTheme } from './canvas/useAutoTheme';

type Handlers = {
	patchBg: Mock<(patch: Partial<BackgroundSpec>) => void>;
	setBgKind: Mock<(kind: BackgroundKind) => void>;
	clearBg: Mock<() => void>;
	refreshWallpapers: Mock<() => void>;
};

function handlers(): Handlers {
	return {
		patchBg: vi.fn(),
		setBgKind: vi.fn(),
		clearBg: vi.fn(),
		refreshWallpapers: vi.fn()
	};
}

function renderPanel(
	bg: BackgroundSpec | undefined,
	opts: {
		wallpaperFiles?: string[];
		autoTheme?: AutoTheme;
		onClearTokens?: () => void;
	} = {}
) {
	const h = handlers();
	const utils = render(
		<BackgroundPanel
			bg={bg}
			wallpaperFiles={opts.wallpaperFiles ?? []}
			refreshWallpapers={h.refreshWallpapers}
			patchBg={h.patchBg}
			setBgKind={h.setBgKind}
			clearBg={h.clearBg}
			autoTheme={opts.autoTheme}
			onClearTokens={opts.onClearTokens}
		/>
	);
	return { ...utils, h };
}

const box = (name: string) => screen.getByRole('combobox', { name });
const kind = (name: string) => screen.getByRole('radio', { name });
const pick = (name: string, option: string) => {
	fireEvent.click(box(name));
	fireEvent.click(screen.getByRole('option', { name: option }));
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('BackgroundPanel — type picker', () => {
	it('offers every kind and shows None with no background', () => {
		renderPanel(undefined);
		expect(kind('None')).toBeChecked();
		expect(kind('None')).toHaveAccessibleDescription(/desktop wallpaper shows/);
		expect(screen.getByRole('group', { name: 'Type' })).toBeVisible();
		expect(screen.getAllByRole('radio').map((o) => o.getAttribute('aria-label'))).toEqual([
			'None',
			'Color',
			'Image',
			'Video',
			'Web page'
		]);
	});

	it('picking a kind emits setBgKind, not clearBg', () => {
		const { h } = renderPanel(undefined);
		fireEvent.click(kind('Color'));
		expect(h.setBgKind).toHaveBeenCalledWith('color');
		expect(h.clearBg).not.toHaveBeenCalled();
	});

	it('picking "None" emits clearBg', () => {
		const { h } = renderPanel({ kind: 'color', src: '#102030' });
		expect(kind('Color')).toBeChecked();
		fireEvent.click(kind('None'));
		expect(h.clearBg).toHaveBeenCalledTimes(1);
		expect(h.setBgKind).not.toHaveBeenCalled();
	});
});

describe('BackgroundPanel — colour kind', () => {
	it('shows a colour input seeded from a valid src and emits the new colour', () => {
		const { container, h } = renderPanel({ kind: 'color', src: '#abcdef' });
		const color = container.querySelector('input[type="color"]') as HTMLInputElement;
		expect(color.value).toBe('#abcdef');
		fireEvent.change(color, { target: { value: '#112233' } });
		expect(h.patchBg).toHaveBeenCalledWith({ src: '#112233' });
	});

	it('falls back to a default colour when src is not a valid hex', () => {
		const { container } = renderPanel({ kind: 'color', src: 'not-a-colour' });
		const color = container.querySelector('input[type="color"]') as HTMLInputElement;
		expect(color.value).toBe('#0b0b0e');
	});

	it('falls back to the default colour when src is missing entirely', () => {
		const { container } = renderPanel({ kind: 'color' });
		const color = container.querySelector('input[type="color"]') as HTMLInputElement;
		expect(color.value).toBe('#0b0b0e');
	});
});

describe('BackgroundPanel — web kind', () => {
	it('commits a trimmed URL on blur', () => {
		const { container, h } = renderPanel({ kind: 'web', src: 'https://a' });
		const url = container.querySelector('input[type="text"]') as HTMLInputElement;
		expect(url.value).toBe('https://a');
		fireEvent.change(url, { target: { value: '  https://b  ' } });
		fireEvent.blur(url);
		expect(h.patchBg).toHaveBeenCalledWith({ src: 'https://b' });
	});

	it('renders an empty URL field for a web background with no src yet', () => {
		const { container } = renderPanel({ kind: 'web' });
		const url = container.querySelector('input[type="text"]') as HTMLInputElement;
		expect(url.value).toBe('');
	});
});

describe('BackgroundPanel — media kinds (image/video)', () => {
	it('chooses a file from the folder', () => {
		const { h } = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png', 'b.jpg'] }
		);
		expect(box('File')).toHaveTextContent('a.png');
		pick('File', 'b.jpg');
		expect(h.patchBg).toHaveBeenCalledWith({ src: 'b.jpg' });
	});

	it('keeps showing a chosen file that has left the folder', () => {
		renderPanel({ kind: 'image', src: 'gone.png' }, { wallpaperFiles: ['a.png'] });
		expect(box('File')).toHaveTextContent('gone.png');
	});

	it('refreshes the files and opens their folder', () => {
		const { h } = renderPanel({ kind: 'image' }, { wallpaperFiles: ['a.png'] });
		expect(box('File')).toHaveTextContent('Choose a file');
		fireEvent.click(screen.getByRole('button', { name: 'Refresh files' }));
		expect(h.refreshWallpapers).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole('button', { name: 'Open folder' }));
		expect(openWallpapersDir).toHaveBeenCalledTimes(1);
	});

	it('explains an empty folder', () => {
		renderPanel({ kind: 'image' });
		expect(screen.getByText(/No files yet/)).toBeVisible();
		expect(screen.queryByRole('combobox', { name: 'File' })).toBeNull();
	});

	it('changes the fit', () => {
		const { h } = renderPanel({ kind: 'video', src: 'clip.mp4' });
		pick('Fit', 'Contain');
		expect(h.patchBg).toHaveBeenCalledWith({ fit: 'contain' });
	});
});

describe('BackgroundPanel — video switches', () => {
	it('muted/loop default to checked and toggling emits the patch', () => {
		const { getByLabelText, h } = renderPanel({ kind: 'video', src: 'clip.mp4' });
		const muted = getByLabelText('Muted') as HTMLInputElement;
		const loop = getByLabelText('Loop') as HTMLInputElement;
		expect(muted.checked).toBe(true);
		expect(loop.checked).toBe(true);
		fireEvent.click(muted);
		expect(h.patchBg).toHaveBeenCalledWith({ mute: false });
		fireEvent.click(loop);
		expect(h.patchBg).toHaveBeenCalledWith({ loop: false });
	});
});

describe('BackgroundPanel — opacity/dim/remove (any background)', () => {
	it('labels show the rounded percentages and the sliders emit numeric patches', () => {
		const { container, h } = renderPanel({
			kind: 'color',
			src: '#102030',
			opacity: 0.6,
			dim: 0.25
		});
		const ranges = [...container.querySelectorAll('input[type="range"]')] as HTMLInputElement[];
		expect(ranges[0].closest('label')).toHaveTextContent('Opacity60%');
		expect(ranges[1].closest('label')).toHaveTextContent('Dim25%');
		fireEvent.change(ranges[0], { target: { value: '0.5' } });
		expect(h.patchBg).toHaveBeenCalledWith({ opacity: 0.5 });
		fireEvent.change(ranges[1], { target: { value: '0.4' } });
		expect(h.patchBg).toHaveBeenCalledWith({ dim: 0.4 });
	});

	it('Remove background emits clearBg', () => {
		const { getByText, h } = renderPanel({ kind: 'color', src: '#102030' });
		fireEvent.click(getByText('Remove background'));
		expect(h.clearBg).toHaveBeenCalledTimes(1);
	});

	it('renders no opacity/dim/remove controls when there is no background', () => {
		const { container, queryByText } = renderPanel(undefined);
		expect(container.querySelector('input[type="range"]')).toBeNull();
		expect(queryByText('Remove background')).toBeNull();
	});
});

describe('BackgroundPanel — auto theme (image only)', () => {
	const autoTheme = (over: Partial<AutoTheme> = {}): AutoTheme => ({
		canAuto: true,
		busy: false,
		status: 'idle',
		run: vi.fn(() => Promise.resolve()),
		resetStatus: vi.fn(),
		...over
	});

	const open = () => fireEvent.click(screen.getByRole('button', { name: 'Match widget colors' }));

	it('runs the wallpaper sampler on click', () => {
		const at = autoTheme();
		const { getByText } = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png'], autoTheme: at }
		);
		open();
		fireEvent.click(getByText('Use image colors'));
		expect(at.run).toHaveBeenCalledTimes(1);
	});

	it('shows a busy label and disables the button while sampling', () => {
		const at = autoTheme({ busy: true });
		const { getByText } = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png'], autoTheme: at }
		);
		open();
		const btn = getByText('Reading…') as HTMLButtonElement;
		expect(btn.disabled).toBe(true);
		expect(btn.getAttribute('aria-busy')).toBe('true');
	});

	it('Reset colors clears tokens and the status', () => {
		const at = autoTheme();
		const onClearTokens = vi.fn();
		const { getByText } = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png'], autoTheme: at, onClearTokens }
		);
		open();
		fireEvent.click(getByText('Reset colors'));
		expect(onClearTokens).toHaveBeenCalledTimes(1);
		expect(at.resetStatus).toHaveBeenCalledTimes(1);
	});

	it('reports the done / fail status', () => {
		const done = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png'], autoTheme: autoTheme({ status: 'done' }) }
		);
		open();
		expect(() => done.getByText(/Applied/)).not.toThrow();
		done.unmount();

		const fail = renderPanel(
			{ kind: 'image', src: 'a.png' },
			{ wallpaperFiles: ['a.png'], autoTheme: autoTheme({ status: 'fail' }) }
		);
		open();
		expect(() => fail.getByText(/Couldn’t read the image’s colors/)).not.toThrow();
	});

	it('hides the auto-theme block for a non-image background', () => {
		const { queryByText } = renderPanel(
			{ kind: 'video', src: 'clip.mp4' },
			{ wallpaperFiles: ['clip.mp4'], autoTheme: autoTheme() }
		);
		expect(queryByText('Match widget colors')).toBeNull();
	});
});

it('leaves an address alone unless it changed', () => {
	const { h } = renderPanel({ kind: 'web' });
	const field = screen.getByLabelText('Address');
	fireEvent.blur(field);
	expect(h.patchBg).not.toHaveBeenCalled();
	fireEvent.blur(field, { target: { value: ' https://a.example ' } });
	expect(h.patchBg).toHaveBeenCalledWith({ src: 'https://a.example' });
});
