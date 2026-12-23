// Answers MCP requests in Studio: one at a time, against the revision an agent last saw.
import type { McpStudioTools } from './studioTools';

export type McpStudioRequest =
	| { id: string; name: string; args: unknown; cancelled?: false }
	| { id: string; cancelled: true };
type ToolRequest = Extract<McpStudioRequest, { name: string }>;

export async function whileActive<T>(
	task: Promise<T>,
	signal: AbortSignal
): Promise<T | undefined> {
	let abort!: () => void;
	const cancelled = new Promise<undefined>((resolve) => {
		abort = () => resolve(undefined);
		signal.addEventListener('abort', abort, { once: true });
	});
	try {
		return await Promise.race([task, cancelled]);
	} finally {
		signal.removeEventListener('abort', abort);
	}
}

export function createMcpStudioController(
	ports: { claim(id: string): Promise<boolean>; reply(id: string, result: unknown): Promise<void> },
	tools: McpStudioTools
) {
	const pending = new Map<string, AbortController>();
	let disposed = false;
	let queue = Promise.resolve();
	const execute = async (request: ToolRequest, signal: AbortSignal) => {
		if (disposed || signal.aborted) return;
		if (!(await whileActive(ports.claim(request.id), signal)) || disposed || signal.aborted) return;
		let result: unknown;
		try {
			result = await whileActive(
				tools.call(request.name, request.args, signal, request.id),
				signal
			);
		} catch (error) {
			result = { error: error instanceof Error ? error.message : String(error) };
		}
		if (!disposed && !signal.aborted) await whileActive(ports.reply(request.id, result), signal);
	};
	return {
		handle(request: McpStudioRequest) {
			if (request.cancelled) {
				pending.get(request.id)?.abort();
				tools.forget(request.id);
				return Promise.resolve();
			}
			if (disposed || pending.has(request.id)) return Promise.resolve();
			const controller = new AbortController();
			pending.set(request.id, controller);
			const next = queue
				.then(() => execute(request, controller.signal))
				.finally(() => pending.delete(request.id));
			queue = next.catch(() => {});
			return next;
		},
		dispose() {
			disposed = true;
			for (const controller of pending.values()) controller.abort();
			pending.clear();
		}
	};
}
