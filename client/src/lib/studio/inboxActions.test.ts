import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	keychain: vi.fn(),
	enabled: vi.fn(),
	yolo: vi.fn(),
	read: vi.fn(),
	approve: vi.fn(),
	refresh: vi.fn(),
	log: vi.fn()
}));
vi.mock('../appUpdate', () => ({ setClaudeKeychain: mocks.keychain }));
vi.mock('../bridge/logging', () => ({ logClient: mocks.log }));
vi.mock('../bridge/mcp', () => ({
	mcpStatus: async () => ({ enabled: mocks.enabled(), yolo: mocks.yolo() })
}));
vi.mock('../widgets/plugins/ai-usage-commands', () => ({ readAiUsage: mocks.read }));
vi.mock('../widgets/plugins/ai-usage-source', () => ({
	approveUsageCommand: mocks.approve,
	requestUsageRefresh: mocks.refresh
}));
vi.mock('../widgets/plugins/packages', () => ({ togglePackage: vi.fn() }));
import { usageProviders } from '../core/aiUsage';
import { allowForAgent as allow, type Allowable } from './inboxActions';
import { runsStore } from './inboxState';

const [provider] = usageProviders([{ source: 'command', label: 'Team', command: 'x --key 1' }]);
const command: Allowable = { kind: 'command', id: 'command:x', provider };
const claude: Allowable = { kind: 'claude', id: 'claude' };
const allowForAgent = (item: Allowable, signal = new AbortController().signal) =>
	allow(item, signal);
const logged = () => mocks.log.mock.calls.map(([, , message]) => message);

beforeEach(() => {
	vi.useFakeTimers();
	vi.resetAllMocks();
	mocks.enabled.mockReturnValue(true);
	mocks.yolo.mockReturnValue(true);
	runsStore.set({});
});
afterEach(() => vi.useRealTimers());

it('does nothing for an agent while yolo mode is off', async () => {
	mocks.yolo.mockReturnValue(false);
	await expect(allowForAgent(command)).rejects.toThrow('Only the user can allow this');
	expect(mocks.read).not.toHaveBeenCalled();
	expect(mocks.log).not.toHaveBeenCalled();
});

it('tries a command, allows it, and logs both without the command', async () => {
	expect(await allowForAgent(command)).toBe('allowed');
	expect(mocks.approve).toHaveBeenCalledExactlyOnceWith(provider);
	expect(logged()).toEqual([
		'an agent asked to allow: Team usage command',
		'allowed for an agent: Team usage command'
	]);
	expect(mocks.log.mock.calls.every(([level]) => level === 'warn')).toBe(true); // Logs shows these
	expect(JSON.stringify(mocks.log.mock.calls)).not.toContain('--key');
});

it.each([mocks.yolo, mocks.enabled])(
	'does not allow a command when yolo mode or MCP went off while it was tried',
	async (setting) => {
		mocks.read.mockImplementation(async () => void setting.mockReturnValue(false));
		await expect(allowForAgent(command)).rejects.toThrow('was turned off before');
		expect(mocks.approve).not.toHaveBeenCalled();
	}
);

it('does not allow a command when the agent cancelled while it was tried', async () => {
	const request = new AbortController();
	mocks.read.mockImplementation(async () => request.abort());
	await expect(allowForAgent(command, request.signal)).rejects.toThrow('cancelled');
	expect(mocks.approve).not.toHaveBeenCalled();
});

it('logs and passes on why it failed', async () => {
	mocks.read.mockRejectedValue('not JSON');
	await expect(allowForAgent(command)).rejects.toThrow('not JSON');
	expect(logged()[1]).toContain('not allowed for an agent (not JSON)');
	expect(runsStore.getSnapshot()[command.id]).toEqual({ busy: false, error: 'not JSON' });
});

it('answers before macOS was, and does not ask twice', async () => {
	let answer!: () => void;
	mocks.keychain.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
	const first = allowForAgent(claude);
	await vi.advanceTimersByTimeAsync(12_000);
	expect(await first).toBe('running');
	expect(await allowForAgent(claude)).toBe('running');
	expect(mocks.keychain).toHaveBeenCalledOnce();
	answer();
	await vi.advanceTimersByTimeAsync(0);
	expect(mocks.refresh).toHaveBeenCalledOnce();
	expect(logged()).toHaveLength(2);
});
