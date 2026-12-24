import { invoke } from '@tauri-apps/api/core';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useStudioDevices } from './useStudioDevices';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../stt', () => ({ listMicrophones: () => Promise.reject(new Error('no permission')) }));

it('lists what can be read, and names a display the best way known', async () => {
	vi.mocked(invoke).mockImplementation(async (command) =>
		command === 'list_audio_outputs'
			? [{ id: 'out', name: 'Speakers' }]
			: [
					{ gdi: '\\\\.\\DISPLAY1', friendly: 'Dell', stable: 'dell-1' },
					{ gdi: '\\\\.\\DISPLAY2', friendly: '' }
				]
	);
	const { result } = renderHook(() => useStudioDevices());
	await waitFor(() => expect(result.current.displayNames).toHaveLength(2));
	expect(result.current).toEqual({
		audioOutputs: [{ id: 'out', name: 'Speakers' }],
		microphones: [],
		displayNames: [
			{ id: 'dell-1', name: 'Dell' },
			{ id: '\\\\.\\DISPLAY2', name: '\\\\.\\DISPLAY2' }
		]
	});
});
