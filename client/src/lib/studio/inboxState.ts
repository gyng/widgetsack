// What Studio remembers about the Inbox until it is closed.
import { createStore } from '../../stores/createStore';

/** Put away until Studio is next opened. */
export const dismissedStore = createStore<readonly string[]>([]);
export const dismiss = (id: string) => dismissedStore.update((ids) => [...ids, id]);

/** What an item's button is doing or how it failed, kept while other pages show. */
export type InboxRun = { busy: boolean; error: string };
export const runsStore = createStore<Readonly<Record<string, InboxRun>>>({});
export async function runItem(id: string, run: () => unknown): Promise<void> {
	const set = (busy: boolean, error = '') =>
		runsStore.update((runs) => ({ ...runs, [id]: { busy, error } }));
	set(true);
	try {
		await run();
		set(false);
	} catch (err) {
		set(false, String(err));
	}
}
