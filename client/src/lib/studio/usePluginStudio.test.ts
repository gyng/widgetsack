import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { container, type MonitorLayout } from '../core/layoutTree';
import type { AssistantOp } from '../core/llm';
import type { EditorState } from '../widgets/canvas/types';
import type { Plugin, StudioApi } from '../widgets/plugin';
import { usePluginStudio } from './usePluginStudio';

afterEach(() => void vi.restoreAllMocks());

const addClock: AssistantOp[] = [{ op: 'addWidget', widgetType: 'clock' }];

function open({ previewing = false, before = [] as Plugin[] } = {}) {
	const apis: StudioApi[] = [];
	const cleanup = vi.fn();
	const studio = (api: StudioApi) => {
		apis.push(api);
		return cleanup;
	};
	const plugins = [...before, { id: 'ai', name: 'AI', studio }];
	const start: MonitorLayout = { root: container('root', 'col', []), floating: [] };
	const monitorRef = { current: start };
	const commitOp = vi.fn();
	const hook = renderHook(() => usePluginStudio({ plugins, monitorRef, previewing, commitOp }));
	return { api: apis[0], apis, cleanup, start, monitorRef, commitOp, ...hook };
}

it('changes the layout as one step, and a second change builds on the first', () => {
	const { api, monitorRef, commitOp } = open();
	const first = api.apply(addClock);
	const second = api.apply(addClock);
	expect(first).toMatchObject({ applied: 1, errors: [] });
	expect(api.monitor()).toBe(monitorRef.current);
	expect(JSON.stringify(api.monitor())).toContain(first.addedIds[0]);
	const state = { selectedId: 'old' } as EditorState;
	expect(commitOp.mock.lastCall![0](state)).toEqual({
		monitor: monitorRef.current,
		selectedId: second.addedIds[0]
	});
});

it('keeps the selection when nothing was added, and does nothing without a change', () => {
	const { api, commitOp } = open();
	const { addedIds } = api.apply(addClock);
	api.apply([{ op: 'removeWidget', id: addedIds[0] }]);
	expect(commitOp.mock.lastCall![0]({ selectedId: 'old' }).selectedId).toBe('old');
	commitOp.mockClear();
	expect(api.apply([{ op: 'removeWidget', id: 'nothing' }]).applied).toBe(0);
	expect(commitOp).not.toHaveBeenCalled();
});

it('refuses while a template is previewed', () => {
	const { api, monitorRef, start, commitOp } = open({ previewing: true });
	expect(api.apply(addClock)).toMatchObject({ applied: 0, errors: [expect.any(String)] });
	expect(monitorRef.current).toBe(start);
	expect(commitOp).not.toHaveBeenCalled();
});

it('gives the editor to every plugin once, whatever the others do', () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	const broken = {
		id: 'broken',
		name: 'Broken',
		studio: () => {
			throw new Error('no');
		}
	};
	const { apis, rerender, unmount, cleanup } = open({ before: [broken, { id: 'x', name: 'X' }] });
	rerender();
	expect(apis).toHaveLength(1);
	expect(warn).toHaveBeenCalledOnce();
	unmount();
	expect(cleanup).toHaveBeenCalledOnce();
});
