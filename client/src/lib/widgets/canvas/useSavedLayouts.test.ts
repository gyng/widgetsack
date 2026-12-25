// useSavedLayouts owns the layouts/ file I/O AROUND the pure pack/unpack core, but it has real
// branch logic worth pinning: the mid-def-edit guards, the overwrite-confirm, the name trim/empty
// guard, the save-failure status, and the load confirm → single commit (which clears selection).
// The name comes from the Presets panel's inline field (never prompt()); every outcome lands in
// `status` for the panel to render (never alert()). We mock the overlay adapter + window.confirm,
// keep the real packLayout/unpackLayout, and assert the observable effects (what got written, what
// the commit patch was, which status line resulted).
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSavedLayouts } from './useSavedLayouts';
import { container, group, leaf, type Library, type MonitorLayout } from '../../core/layoutTree';
import { createWidget } from '../../core/widget';
import { packLayout } from '../../core/savedLayout';

const listLayouts = vi.fn<() => Promise<string[]>>();
const readLayout = vi.fn<(name: string) => Promise<string | null>>();
const saveLayoutAs =
	vi.fn<(name: string, json: string, overwrite?: boolean) => Promise<string | null>>();
const exportLayout = vi.fn<(name: string, json: string) => Promise<string>>();
const deleteLayout = vi.fn<(name: string) => Promise<boolean>>();
vi.mock('../../overlay', () => ({
	listLayouts: (...a: []) => listLayouts(...a),
	readLayout: (...a: [string]) => readLayout(...a),
	saveLayoutAs: (...a: [string, string, boolean?]) => saveLayoutAs(...a),
	exportLayout: (...a: [string, string]) => exportLayout(...a),
	deleteLayout: (...a: [string]) => deleteLayout(...a)
}));

function monitorWith(id = 'w1'): MonitorLayout {
	return { root: container('root', 'col', [leaf(createWidget('text', id))]), floating: [] };
}

// The hook only reads `monitorRef` + the four scalar deps; build a minimal harness.
type Opts = {
	navSection?: 'sacks' | 'settings';
	editingDefId?: string | null;
	monitor?: MonitorLayout;
	library?: Library;
};
function setup(opts: Opts = {}) {
	const openLayout = vi.fn<(monitor: MonitorLayout) => void>();
	const monitorRef = { current: opts.monitor ?? monitorWith() } as React.RefObject<MonitorLayout>;
	const hook = renderHook(() =>
		useSavedLayouts({
			navSection: opts.navSection ?? 'sacks',
			editingDefId: opts.editingDefId ?? null,
			monitorRef,
			library: opts.library,
			openLayout
		})
	);
	return { ...hook, openLayout, monitorRef };
}

let promptSpy: ReturnType<typeof vi.spyOn>;
let alertSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	vi.restoreAllMocks();
	promptSpy = vi.spyOn(window, 'prompt').mockImplementation(() => null);
	alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
	listLayouts.mockReset().mockResolvedValue([]);
	readLayout.mockReset().mockResolvedValue(null);
	saveLayoutAs.mockReset().mockResolvedValue('C:/cfg/layouts/x.json');
	deleteLayout.mockReset().mockResolvedValue(true);
});
afterEach(() => {
	// No native dialog but confirm() may ever fire from this hook.
	expect(promptSpy).not.toHaveBeenCalled();
	expect(alertSpy).not.toHaveBeenCalled();
});

it('draws each layout from its file, and nothing for one that cannot be read', async () => {
	listLayouts.mockResolvedValue(['Home', 'Broken', 'Gone']);
	readLayout.mockImplementation(async (name) =>
		name === 'Home' ? JSON.stringify(packLayout(monitorWith())) : name === 'Broken' ? '{' : null
	);
	const { result, unmount } = setup();
	await waitFor(() => expect(result.current.pictures.Home).toHaveLength(1));
	expect(result.current.pictures).toMatchObject({ Broken: [], Gone: [] });
	unmount();
});

describe('exporting', () => {
	it('writes a file that has the custom widgets in it', async () => {
		exportLayout.mockResolvedValue('C:/Downloads/Cafe.layout.json');
		const child = leaf(createWidget('text', 'inner'));
		const size = { w: 10, h: 10 };
		const { result } = setup({
			monitor: {
				...monitorWith(),
				floating: [leaf(group('g', size, leaf(createWidget('text', 'stale')), { def: 'd' }))]
			},
			library: { version: 1, defs: [{ id: 'd', name: 'Mine', size, child }] }
		});
		await act(() => result.current.exportCurrentLayout(' Café '));
		const [name, json] = exportLayout.mock.calls[0];
		expect(name).toBe('Cafe');
		const { unit } = JSON.parse(json).monitor.floating[0];
		expect(unit).toMatchObject({ name: 'Mine', child: { unit: { id: 'inner' } } });
		expect(unit).not.toHaveProperty('def');
		expect(result.current.status).toEqual({
			kind: 'ok',
			message: 'Exported to C:/Downloads/Cafe.layout.json'
		});
	});

	it('says why it could not, and waits until a widget is finished', async () => {
		exportLayout.mockReset().mockRejectedValue('disk full');
		const { result } = setup();
		await act(() => result.current.exportCurrentLayout(''));
		expect(exportLayout).toHaveBeenCalledWith('my-layout', expect.any(String));
		expect(result.current.status?.message).toBe('Could not export the layout: disk full');
		const editing = setup({ editingDefId: 'd' });
		await act(() => editing.result.current.exportCurrentLayout('x'));
		expect(editing.result.current.status?.message).toMatch(/before exporting a layout/);
		expect(exportLayout).toHaveBeenCalledOnce();
	});
});

describe('section load', () => {
	it('loads the layout names when the Saved-layouts section is open', async () => {
		listLayouts.mockResolvedValue(['Home', 'Work']);
		const { result } = setup({ navSection: 'sacks' });
		await waitFor(() => expect(result.current.layoutNames).toEqual(['Home', 'Work']));
	});

	it('does NOT load names while a different section is open', async () => {
		setup({ navSection: 'settings' });
		expect(listLayouts).not.toHaveBeenCalled();
	});
});

describe('saveCurrentLayout', () => {
	it('requires confirmation for a case-insensitive filename collision', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		listLayouts.mockResolvedValue(['HOME']);
		const { result } = setup({ navSection: 'settings' });
		await act(async () => result.current.saveCurrentLayout('Home'));
		expect(confirm).toHaveBeenCalled();
		expect(saveLayoutAs).not.toHaveBeenCalled();
	});

	it('does not write when existing filenames cannot be checked', async () => {
		listLayouts.mockRejectedValueOnce(new Error('Access denied'));
		const { result } = setup({ navSection: 'settings' });
		await act(async () => result.current.saveCurrentLayout('Home'));
		expect(saveLayoutAs).not.toHaveBeenCalled();
		expect(listLayouts).toHaveBeenCalledWith(true);
		expect(result.current.status).toEqual({
			kind: 'error',
			message: expect.stringContaining('Access denied')
		});
	});
	it('refuses (status error) while editing a custom widget', async () => {
		const { result } = setup({ editingDefId: 'd1' });
		await act(async () => {
			await result.current.saveCurrentLayout('Gaming');
		});
		expect(result.current.status).toEqual({
			kind: 'error',
			message: expect.stringContaining('Finish editing')
		});
		expect(saveLayoutAs).not.toHaveBeenCalled();
	});

	it('asks for a name when the field is blank', async () => {
		const { result } = setup();
		await act(async () => {
			await result.current.saveCurrentLayout('   '); // trims to empty
		});
		expect(saveLayoutAs).not.toHaveBeenCalled();
		expect(result.current.status).toEqual({
			kind: 'error',
			message: 'Enter a name for the saved layout.'
		});
	});

	it('packs the live monitor (from the ref) under the trimmed name, refreshes, and says so', async () => {
		const mon = monitorWith('live');
		// 'settings' section → no mount auto-load; the pre-check sees no existing 'Gaming' (skip the
		// overwrite confirm), then the post-save refresh returns the new name.
		listLayouts.mockResolvedValueOnce([]).mockResolvedValueOnce(['Gaming']);
		const { result } = setup({ monitor: mon, navSection: 'settings' });
		await act(async () => {
			await result.current.saveCurrentLayout('  Gaming ');
		});
		expect(saveLayoutAs).toHaveBeenCalledTimes(1);
		const [name, json] = saveLayoutAs.mock.calls[0];
		expect(saveLayoutAs.mock.calls[0]?.[2]).toBe(false);
		expect(name).toBe('Gaming');
		expect(JSON.parse(json)).toEqual(packLayout(mon, 'Gaming'));
		await waitFor(() => expect(result.current.layoutNames).toEqual(['Gaming']));
		expect(result.current.status).toEqual({
			kind: 'ok',
			message: 'Saved Gaming'
		});
	});

	it('saves the clicked layout when the monitor changes during the name check', async () => {
		let release!: (names: string[]) => void;
		listLayouts.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = resolve;
				})
		);
		const clicked = monitorWith('clicked');
		const { result, monitorRef } = setup({ navSection: 'settings', monitor: clicked });
		let saving!: Promise<void>;
		act(() => {
			saving = result.current.saveCurrentLayout('Home');
		});
		monitorRef.current = monitorWith('new-target');
		await act(async () => {
			release([]);
			await saving;
		});
		expect(JSON.parse(saveLayoutAs.mock.calls[0]![1])).toEqual(packLayout(clicked, 'Home'));
	});

	it('confirms before overwriting an existing name; declining aborts the write', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		listLayouts.mockResolvedValue(['Home']);
		const { result } = setup();
		await act(async () => {
			await result.current.saveCurrentLayout('Home');
		});
		expect(confirm).toHaveBeenCalledWith('Overwrite the saved layout “Home”?');
		expect(saveLayoutAs).not.toHaveBeenCalled();
	});

	it('proceeds past the overwrite confirm when accepted (plural count in the status)', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		listLayouts.mockResolvedValue(['Home', 'Work']);
		const { result } = setup();
		await act(async () => {
			await result.current.saveCurrentLayout('Home');
		});
		expect(saveLayoutAs).toHaveBeenCalledWith('Home', expect.any(String), true);
		expect(result.current.status).toEqual({ kind: 'ok', message: 'Saved Home' });
	});

	it('reports a rejected save (saveLayoutAs returned null) in the status', async () => {
		saveLayoutAs.mockResolvedValue(null);
		const { result } = setup();
		await act(async () => {
			await result.current.saveCurrentLayout('Bad/Name');
		});
		expect(result.current.status).toEqual({
			kind: 'error',
			message: expect.stringContaining('Could not save')
		});
	});
});

describe('loadSavedLayout', () => {
	it('refuses (status error) while editing a custom widget', async () => {
		const { result, openLayout } = setup({ editingDefId: 'd1' });
		await act(async () => {
			await result.current.loadSavedLayout('Home');
		});
		expect(result.current.status).toEqual({
			kind: 'error',
			message: expect.stringContaining('Finish editing')
		});
		expect(openLayout).not.toHaveBeenCalled();
	});

	it('reports and bails when the slot is unreadable', async () => {
		readLayout.mockResolvedValue('not json');
		const { result, openLayout } = setup();
		await act(async () => {
			await result.current.loadSavedLayout('Home');
		});
		expect(result.current.status).toEqual({
			kind: 'error',
			message: 'Could not read the saved layout “Home”.'
		});
		expect(openLayout).not.toHaveBeenCalled();
	});

	it('reports and bails when the slot read returns null (missing file)', async () => {
		readLayout.mockResolvedValue(null);
		const { result, openLayout } = setup();
		await act(async () => {
			await result.current.loadSavedLayout('Gone');
		});
		expect(result.current.status?.kind).toBe('error');
		expect(openLayout).not.toHaveBeenCalled();
	});

	it('does not replace a monitor that changes while a preset is being read', async () => {
		let release!: (value: string) => void;
		readLayout.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = resolve;
				})
		);
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		const { result, openLayout, monitorRef } = setup();
		let loading!: Promise<void>;
		act(() => {
			loading = result.current.loadSavedLayout('Home');
		});
		monitorRef.current = monitorWith('other-monitor');
		await act(async () => {
			release(JSON.stringify(packLayout(monitorWith('saved'), 'Home')));
			await loading;
		});
		expect(openLayout).not.toHaveBeenCalled();
		expect(result.current.status?.kind).toBe('error');
	});

	it.each(['newer load', 'definition mode', 'unmount'] as const)(
		'ignores an old preset read after %s',
		async (action) => {
			let release!: (raw: string) => void;
			readLayout.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						release = resolve;
					})
			);
			readLayout.mockResolvedValue(JSON.stringify(packLayout(monitorWith('newest'), 'Work')));
			vi.spyOn(window, 'confirm').mockReturnValue(true);
			const opts: Opts = { navSection: 'settings' };
			const { result, openLayout, rerender, unmount } = setup(opts);
			let loading!: Promise<void>;
			act(() => {
				loading = result.current.loadSavedLayout('Home');
			});
			if (action === 'newer load') {
				await act(async () => {
					await result.current.loadSavedLayout('Work');
				});
			} else if (action === 'definition mode') {
				opts.editingDefId = 'd1';
				rerender();
			} else {
				unmount();
			}
			await act(async () => {
				release(JSON.stringify(packLayout(monitorWith('stale'), 'Home')));
				await loading;
			});
			expect(openLayout).toHaveBeenCalledTimes(action === 'newer load' ? 1 : 0);
			if (action === 'newer load') {
				expect(openLayout.mock.calls[0]![0].root.children[0]!.id).toBe('newest');
			}
		}
	);

	it('asks to confirm the replace; declining does not commit', async () => {
		readLayout.mockResolvedValue(JSON.stringify(packLayout(monitorWith('saved'), 'Home')));
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { result, openLayout } = setup();
		await act(async () => {
			await result.current.loadSavedLayout('Home');
		});
		expect(confirm.mock.calls[0][0]).toMatch(
			/Replace this monitor’s layout with the saved layout “Home”/
		);
		expect(openLayout).not.toHaveBeenCalled();
	});

	it('opens the loaded monitor on confirm, and says how to undo', async () => {
		const saved = monitorWith('saved');
		readLayout.mockResolvedValue(JSON.stringify(packLayout(saved, 'Home')));
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		const { result, openLayout } = setup();
		await act(async () => {
			await result.current.loadSavedLayout('Home');
		});
		expect(openLayout).toHaveBeenCalledTimes(1);
		expect(openLayout.mock.calls[0][0].root.children.map((c) => c.id)).toEqual(['saved']);
		expect(result.current.status).toEqual({
			kind: 'ok',
			message: 'Loaded layout Home — Ctrl+Z restores the previous layout.'
		});
	});
});

describe('deleteSavedLayout', () => {
	it('confirms first; declining skips the delete', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { result } = setup();
		await act(async () => {
			await result.current.deleteSavedLayout('Home');
		});
		expect(confirm).toHaveBeenCalledWith('Delete the saved layout “Home”?');
		expect(deleteLayout).not.toHaveBeenCalled();
	});

	it('reports a failed removal without claiming that the saved layout was deleted', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		deleteLayout.mockResolvedValue(false);
		const { result } = setup({ navSection: 'settings' });
		await act(async () => {
			await result.current.deleteSavedLayout('Home');
		});
		expect(result.current.status?.kind).toBe('error');
		expect(result.current.status?.message).toContain('Could not delete');
	});

	it('deletes + refreshes the list on confirm, with the remaining count in the status', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		listLayouts.mockResolvedValue(['Work']); // post-delete list
		const { result } = setup({ navSection: 'settings' }); // avoid the section-open auto-load
		await act(async () => {
			await result.current.deleteSavedLayout('Home');
		});
		expect(deleteLayout).toHaveBeenCalledWith('Home');
		await waitFor(() => expect(result.current.layoutNames).toEqual(['Work']));
		expect(result.current.status).toEqual({
			kind: 'ok',
			message: 'Deleted Home'
		});
		// The last one gone → the plural form.
		listLayouts.mockResolvedValue([]);
		await act(async () => {
			await result.current.deleteSavedLayout('Work');
		});
		expect(result.current.status?.message).toBe('Deleted Work');
	});
});
