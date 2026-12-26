import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { followCovered } from './resting';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

let fire: (payload: string[]) => void;
const unlisten = vi.fn();

beforeEach(() => {
	vi.mocked(invoke).mockReset();
	vi.mocked(listen).mockImplementation(async (event, handler) => {
		fire = (payload) => handler({ id: 1, event, payload } as never);
		return unlisten;
	});
});

describe('followCovered', () => {
	it('says whether this window is covered, at first and after every change', async () => {
		vi.mocked(invoke).mockResolvedValue(['main']);
		const apply = vi.fn();
		await expect(followCovered('main', apply)).resolves.toBe(unlisten);
		fire(['overlay-1']);
		fire(['overlay-1', 'main']);
		expect(apply.mock.calls).toEqual([[true], [false], [true]]);
	});

	it('takes a change over an older first answer', async () => {
		let answer: (labels: string[]) => void = () => undefined;
		vi.mocked(invoke).mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const apply = vi.fn();
		const following = followCovered('main', apply);
		await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
		fire(['main']);
		answer([]);
		await following;
		expect(apply.mock.calls).toEqual([[true]]);
	});

	it('leaves the widgets alone when it cannot tell', async () => {
		vi.mocked(invoke).mockRejectedValue(new Error('no backend'));
		const apply = vi.fn();
		await followCovered('main', apply);
		expect(apply).not.toHaveBeenCalled();
	});
});
