import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mcpSetPreferences, mcpStatus, type McpStatus } from '../bridge/mcp';
import { mcpProblem, mcpStore } from '../mcpState';
import McpSwitch, { McpInvite } from './McpSwitch';

vi.mock('../bridge/mcp', () => ({ mcpStatus: vi.fn(), mcpSetPreferences: vi.fn() }));
const off = { enabled: false, browserAccess: true, yolo: true, running: false } as McpStatus;
const show = async (onFail = vi.fn()) => {
	render(<McpSwitch onFail={onFail} />);
	await act(async () => undefined);
	return { onFail, box: screen.getByLabelText('Let agents connect') };
};
const click = (box: HTMLElement) => act(async () => void fireEvent.click(box));

beforeEach(() => {
	mcpStore.set(null);
	mcpProblem.set('');
	vi.mocked(mcpStatus).mockResolvedValue(off);
});

it('turns the connection on, and leaves the rest as it was', async () => {
	vi.mocked(mcpSetPreferences).mockResolvedValueOnce({ ...off, enabled: true });
	const { box, onFail } = await show();
	expect(box).not.toBeChecked();
	await click(box);
	expect(mcpSetPreferences).toHaveBeenCalledWith(true, true, true);
	expect(box).toBeChecked();
	expect(onFail).not.toHaveBeenCalled();
});

it('stays off when that fails, and leads to the reason', async () => {
	vi.mocked(mcpSetPreferences).mockRejectedValueOnce('port in use');
	const { box, onFail } = await show();
	await click(box);
	expect(box).not.toBeChecked();
	expect(onFail).toHaveBeenCalledOnce();
	expect(mcpProblem.getSnapshot()).toBe('port in use');
});

it('waits until the state is known', async () => {
	vi.mocked(mcpStatus).mockRejectedValueOnce('outside the app');
	expect((await show()).box).toBeDisabled();
});

it('offers an empty screen to an agent, and leads to the reason when that fails', async () => {
	vi.mocked(mcpSetPreferences).mockResolvedValueOnce({ ...off, enabled: true });
	const onFail = vi.fn();
	render(<McpInvite onFail={onFail} />);
	await act(async () => undefined);
	const box = screen.getByRole('checkbox', { name: 'Let your AI agent build it with MCP' });
	await click(box);
	expect(box).toBeChecked();
	expect(onFail).not.toHaveBeenCalled();
	vi.mocked(mcpSetPreferences).mockRejectedValueOnce('port in use');
	await click(box);
	expect(onFail).toHaveBeenCalledOnce();
});
