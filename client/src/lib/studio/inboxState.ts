// What Studio remembers about the Inbox until it is closed.
import { createStore } from '../../stores/createStore';
import { errorText } from '../core/errorText';

/** Put away until Studio is next opened. */
export const dismissedStore = createStore<readonly string[]>([]);
export const dismiss = (id: string) => dismissedStore.update((ids) => [...ids, id]);

/** Titles of approvals a toast told about, or that were seen in the Inbox. */
export const toldStore = createStore<readonly string[]>([]);
export const tell = (titles: string[]) => toldStore.update((told) => [...told, ...titles]);
/** Forgets those that no longer wait, so that the next one with that title is told about. */
export const forgetTold = (waiting: string[]) =>
	toldStore.update((told) => {
		const kept = told.filter((title) => waiting.includes(title));
		return kept.length === told.length ? told : kept;
	});

let wasRead!: () => void;
/** Until this, an empty Inbox means only that nothing was read yet. */
export const inboxRead = new Promise<void>((resolve) => (wasRead = resolve));
export const inboxWasRead = () => wasRead();

/** What an item's button is doing or how it failed, kept while other pages show. */
export type InboxRun = { busy: boolean; error: string };
export const runsStore = createStore<Readonly<Record<string, InboxRun>>>({});
/** Resolves to why it failed, or to nothing. */
export async function runItem(id: string, run: () => unknown): Promise<string> {
	const set = (busy: boolean, error = '') =>
		runsStore.update((runs) => ({ ...runs, [id]: { busy, error } }));
	set(true);
	try {
		await run();
		set(false);
		return '';
	} catch (err) {
		const why = errorText(err);
		set(false, why);
		return why;
	}
}
