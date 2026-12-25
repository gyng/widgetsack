import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import McpSettingsPanel from './McpSettingsPanel';
import { mcpStatus, mcpSetPreferences, type McpStatus } from '../bridge/mcp';
import { mcpProblem, mcpStore } from '../mcpState';
import { copyToClipboard } from '../overlay';
vi.mock('../bridge/mcp', () => ({ mcpStatus: vi.fn(), mcpSetPreferences: vi.fn() }));
vi.mock('../overlay', () => ({ copyToClipboard: vi.fn() }));
const off: McpStatus = {
	enabled: false,
	browserAccess: false,
	yolo: false,
	running: false,
	endpoint: null,
	browserUrl: null,
	config: { mcpServers: { widgetsack: { command: 'widgetsack.exe', args: ['--mcp'] } } }
};

it('keeps the configuration out of sight until asked', async () => {
	render(<McpSettingsPanel />);
	await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Enable MCP' })).toBeEnabled());
	expect(screen.queryByLabelText('MCP client configuration')).toBeNull();
	open(/^Set up by hand/);
	await waitFor(() =>
		expect(
			(screen.getByLabelText('MCP client configuration') as HTMLTextAreaElement).value
		).toContain('--mcp')
	);
});
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
	vi.resetAllMocks();
	mcpStore.set(null);
	mcpProblem.set('');
	vi.mocked(mcpStatus).mockResolvedValue(off);
});
it('copies a setup prompt containing the native server configuration and handles clipboard feedback safely', async () => {
	const view = render(<McpSettingsPanel />);
	await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Enable MCP' })).toBeEnabled());
	const copy = screen.getByRole('button', { name: 'Copy setup prompt' });
	vi.mocked(copyToClipboard).mockResolvedValueOnce(true);
	fireEvent.click(copy);
	await screen.findByText('Setup prompt copied.');
	expect(copyToClipboard).toHaveBeenLastCalledWith(expect.stringContaining('studio_read'));
	expect(vi.mocked(copyToClipboard).mock.calls.at(-1)![0]).toContain(
		JSON.stringify(off.config, null, 2)
	);
	expect(vi.mocked(copyToClipboard).mock.calls.at(-1)![0]).toContain(
		'Preserve all other servers and settings'
	);
	vi.mocked(copyToClipboard).mockResolvedValueOnce(false);
	fireEvent.click(copy);
	await screen.findByText('Could not copy the setup prompt.');
	let finish!: (ok: boolean) => void;
	vi.mocked(copyToClipboard).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			})
	);
	fireEvent.click(copy);
	view.unmount();
	await act(async () => finish(true));
});
it('keeps MCP and browser access off by default and copies native stdio configuration after enabling', async () => {
	const { unmount } = render(<McpSettingsPanel />);
	const enabled = screen.getByRole('checkbox', { name: 'Enable MCP' });
	await waitFor(() => expect(enabled).toBeEnabled());
	expect(enabled).not.toBeChecked();
	vi.mocked(mcpSetPreferences).mockResolvedValue({
		...off,
		enabled: true,
		running: true,
		endpoint: 'http://127.0.0.1:1234/mcp'
	});
	fireEvent.click(enabled);
	await waitFor(() => expect(enabled).toBeChecked());
	expect(screen.getByText('Saved.')).toBeVisible();
	expect(screen.queryByText(/Restart Widgetsack to apply changes/)).toBeNull();
	expect(mcpSetPreferences).toHaveBeenCalledWith(true, false, false);
	vi.mocked(copyToClipboard).mockResolvedValue(true);
	open(/^Set up by hand/);
	fireEvent.click(screen.getByText('Copy MCP configuration'));
	await screen.findByText('MCP configuration copied.');
	expect(copyToClipboard).toHaveBeenCalledWith(JSON.stringify(off.config, null, 2));
	vi.mocked(copyToClipboard).mockResolvedValue(false);
	fireEvent.click(screen.getByText('Copy MCP configuration'));
	await screen.findByText('Could not copy the configuration.');
	vi.mocked(mcpSetPreferences).mockResolvedValue({
		...off,
		enabled: true,
		running: true,
		browserAccess: true,
		browserUrl: 'http://127.0.0.1:9222'
	});
	fireEvent.click(screen.getByRole('checkbox', { name: 'Allow browser tools' }));
	await screen.findByText('Browser tools connect to http://127.0.0.1:9222.');
	expect(screen.getByText(/Restart Widgetsack to apply the change/)).toBeVisible();
	expect(mcpSetPreferences).toHaveBeenLastCalledWith(true, true, false);
	unmount();
});
it('reports failed loads and failed toggles without displaying a false enabled state', async () => {
	vi.mocked(mcpStatus).mockRejectedValueOnce(new Error('Unavailable'));
	const { unmount } = render(<McpSettingsPanel />);
	await screen.findByText(/Unavailable/);
	unmount();
	render(<McpSettingsPanel />);
	const enabled = screen.getByRole('checkbox', { name: 'Enable MCP' });
	await waitFor(() => expect(enabled).toBeEnabled());
	vi.mocked(mcpSetPreferences).mockRejectedValueOnce(new Error('Could not bind'));
	fireEvent.click(enabled);
	await screen.findByText(/Could not bind/);
	expect(enabled).not.toBeChecked();
});
it('discards late loads and saves after unmount', async () => {
	let loaded!: (value: McpStatus) => void;
	vi.mocked(mcpStatus).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				loaded = resolve;
			})
	);
	const first = render(<McpSettingsPanel />);
	first.unmount();
	await act(async () => loaded(off));
	let saved!: (value: McpStatus) => void;
	vi.mocked(mcpSetPreferences).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				saved = resolve;
			})
	);
	const second = render(<McpSettingsPanel />);
	await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Enable MCP' })).toBeEnabled());
	fireEvent.click(screen.getByRole('checkbox', { name: 'Enable MCP' }));
	expect(screen.getByRole('checkbox', { name: 'Allow browser tools' })).toBeDisabled();
	second.unmount();
	await act(async () => saved(off));
});

it('ignores late error and clipboard feedback after unmount', async () => {
	let rejectLoad!: (error: Error) => void;
	vi.mocked(mcpStatus).mockImplementationOnce(
		() =>
			new Promise((_resolve, reject) => {
				rejectLoad = reject;
			})
	);
	const a = render(<McpSettingsPanel />);
	a.unmount();
	await act(async () => rejectLoad(new Error('Old load')));
	let rejectSave!: (error: Error) => void;
	vi.mocked(mcpSetPreferences).mockImplementationOnce(
		() =>
			new Promise((_resolve, reject) => {
				rejectSave = reject;
			})
	);
	const b = render(<McpSettingsPanel />);
	await waitFor(() => expect(screen.getByLabelText('Enable MCP')).toBeEnabled());
	fireEvent.click(screen.getByLabelText('Allow browser tools'));
	b.unmount();
	await act(async () => rejectSave(new Error('Old save')));
	vi.mocked(mcpStatus).mockResolvedValue({ ...off, enabled: true, running: true });
	let copied!: (value: boolean) => void;
	vi.mocked(copyToClipboard).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				copied = resolve;
			})
	);
	const c = render(<McpSettingsPanel />);
	open(/^Set up by hand/);
	await waitFor(() => expect(screen.getByText('Copy MCP configuration')).toBeEnabled());
	fireEvent.click(screen.getByText('Copy MCP configuration'));
	c.unmount();
	await act(async () => copied(true));
});

it('turns yolo mode on only after asking, and off without that', async () => {
	render(<McpSettingsPanel />);
	const yolo = screen.getByRole('checkbox', { name: 'Yolo mode' });
	const dialog = () => screen.queryByRole('dialog', { name: 'Turn on yolo mode?' });
	const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
	await waitFor(() => expect(yolo).toBeEnabled());
	fireEvent.click(yolo);
	expect(dialog()).toHaveTextContent('Are you sure?');
	press('Cancel');
	expect(dialog()).toBeNull();
	fireEvent.click(yolo);
	fireEvent.keyDown(dialog()!, { key: 'Escape' });
	expect(dialog()).toBeNull();
	expect(mcpSetPreferences).not.toHaveBeenCalled();
	expect(yolo).not.toBeChecked();

	vi.mocked(mcpSetPreferences).mockResolvedValueOnce({ ...off, yolo: true });
	fireEvent.click(yolo);
	press('Turn on');
	expect(dialog()).toBeNull();
	await waitFor(() => expect(yolo).toBeChecked());
	expect(mcpSetPreferences).toHaveBeenLastCalledWith(false, false, true);

	vi.mocked(mcpSetPreferences).mockResolvedValueOnce(off);
	fireEvent.click(yolo);
	expect(dialog()).toBeNull();
	await waitFor(() => expect(yolo).not.toBeChecked());
	expect(mcpSetPreferences).toHaveBeenLastCalledWith(false, false, false);
});

it('says when MCP is on but could not start', async () => {
	vi.mocked(mcpStatus).mockResolvedValue({ ...off, enabled: true, running: false });
	render(<McpSettingsPanel />);
	expect(await screen.findByText(/MCP couldn’t start/)).toBeVisible();
});

it('copies an example to ask for, and says when it cannot', async () => {
	const { unmount } = render(<McpSettingsPanel />);
	const example = screen.getByRole('button', { name: /^Put CPU, memory/ });
	vi.mocked(copyToClipboard).mockResolvedValueOnce(true);
	fireEvent.click(example);
	await waitFor(() => expect(example).toHaveTextContent(/Copied$/));
	expect(copyToClipboard).toHaveBeenLastCalledWith(expect.stringMatching(/^Put CPU, memory/));
	vi.mocked(copyToClipboard).mockResolvedValueOnce(false);
	fireEvent.click(example);
	await screen.findByText('Could not copy the example.');
	expect(example).not.toHaveTextContent('Copied');
	let finish!: (ok: boolean) => void;
	vi.mocked(copyToClipboard).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
	fireEvent.click(example);
	unmount();
	await act(async () => finish(true));
});
