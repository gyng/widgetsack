// Whether agents can connect (MCP), shared by the switch in the left column and the MCP page.
import { mcpSetPreferences, mcpStatus, type McpStatus } from './bridge/mcp';
import { createStore } from '../stores/createStore';

/** `null` until read. */
export const mcpStore = createStore<McpStatus | null>(null);
/** Why it couldn't be read or changed. */
export const mcpProblem = createStore('');

async function keep(reply: Promise<McpStatus>): Promise<McpStatus | null> {
	try {
		const status = await reply;
		mcpStore.set(status);
		return status;
	} catch (error) {
		mcpProblem.set(String(error));
		return null;
	}
}
export const loadMcp = () => keep(mcpStatus());
/** The new state, or `null` when it could not be changed. */
export function setMcp(enabled: boolean, browserAccess: boolean, yolo: boolean) {
	mcpProblem.set('');
	return keep(mcpSetPreferences(enabled, browserAccess, yolo));
}
