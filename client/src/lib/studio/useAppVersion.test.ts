import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const getVersion = vi.hoisted(() => vi.fn<() => Promise<string>>());
vi.mock('@tauri-apps/api/app', () => ({ getVersion }));

import { useAppVersion } from './useAppVersion';

it('gives the version once it is known, and nothing when it cannot be read', async () => {
	getVersion.mockResolvedValueOnce('1.2.3');
	const known = renderHook(useAppVersion);
	expect(known.result.current).toBeNull();
	await act(async () => undefined);
	expect(known.result.current).toBe('1.2.3');

	getVersion.mockRejectedValueOnce(new Error('no app'));
	const unknown = renderHook(useAppVersion);
	await act(async () => undefined);
	expect(unknown.result.current).toBeNull();
});
