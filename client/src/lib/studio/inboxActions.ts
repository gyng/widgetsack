// Allows what waits in the Inbox, for its page and for agents in yolo mode.
import { setClaudeKeychain } from '../appUpdate';
import { logClient } from '../bridge/logging';
import { mcpStatus } from '../bridge/mcp';
import { inboxText, type Approval } from '../core/inbox';
import { readAiUsage } from '../widgets/plugins/ai-usage-commands';
import { approveUsageCommand, requestUsageRefresh } from '../widgets/plugins/ai-usage-source';
import { togglePackage } from '../widgets/plugins/packages';
import { runItem, runsStore } from './inboxState';

/** Turns a package's new parts on, once the user has read what they can do. */
export const reviewPackage = (item: Extract<Approval, { kind: 'package' }>): Promise<void> =>
	togglePackage(item.packageId, true, (message) => window.confirm(message));

export type Allowable = Exclude<Approval, { kind: 'package' }>;

/** Rejects when it could not be allowed. `still` can stop it after a command was tried. */
export async function allowItem(item: Allowable, still?: () => Promise<void>): Promise<void> {
	if (item.kind === 'claude') {
		await setClaudeKeychain(true);
		requestUsageRefresh();
	} else {
		await readAiUsage(item.provider, item.timeout);
		await still?.();
		approveUsageCommand(item.provider);
	}
}

// Asked for each time, so turning either off counts at once.
async function yoloOn(): Promise<boolean> {
	const { enabled, yolo } = await mcpStatus();
	return enabled && yolo;
}

/** An agent's request gives up after 20 s; macOS and slow commands can take longer. */
const ANSWER_MS = 12_000;

/** Allows it for an agent. `running`: it goes on, and the Inbox shows how it ends. */
export async function allowForAgent(
	item: Allowable,
	signal: AbortSignal
): Promise<'allowed' | 'running'> {
	if (!(await yoloOn()))
		throw new Error(
			'Only the user can allow this, in the Inbox. They can also turn on yolo mode under MCP.'
		);
	if (runsStore.getSnapshot()[item.id]?.busy) return 'running';
	const { title } = inboxText(item);
	// A warning, so Logs shows it without a change of level. Not the command: people paste the log into reports.
	const log = (what: string) => logClient('warn', 'mcp', `${what}: ${title}`);
	log('an agent asked to allow');
	const still = async () => {
		if (signal.aborted) throw new Error('The agent cancelled this before it was allowed.');
		if (!(await yoloOn()))
			throw new Error('MCP or yolo mode was turned off before this was allowed.');
	};
	const run = runItem(item.id, () => allowItem(item, still)).then((error) => {
		log(error ? `not allowed for an agent (${error})` : 'allowed for an agent');
		return error;
	});
	const error = await Promise.race([
		run,
		new Promise<null>((resolve) => setTimeout(resolve, ANSWER_MS, null))
	]);
	if (error) throw new Error(error);
	return error === null ? 'running' : 'allowed';
}
