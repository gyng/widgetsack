import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';
import { openTarget } from './open';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

it('hands over what to open', async () => {
	await openTarget('https://example.com', true);
	expect(invoke).toHaveBeenCalledWith('open_target', { target: 'https://example.com', link: true });
});
