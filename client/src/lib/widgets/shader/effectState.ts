// Which effects are off, and why. One that hung the app or keeps losing the graphics card is stored, so
// every window and the next start leave it alone. A compile error counts for this session, and a slow
// spell or a single loss for a while (`judge`). Editing an effect gives it a new hash, and so a clean slate.
import { createStore, useStore } from '../../../stores/createStore';
import { createPersistedStore } from '../../../stores/persist';
import {
	judge,
	parseOffList,
	turnOff,
	turnOn,
	type OffList,
	type Trouble,
	type TroubleEvent
} from '../../core/effectGuard';

const off = createPersistedStore<OffList>('widgetsack.effects.off', parseOffList);
const failed = createStore<OffList>({});
const resting = createStore<OffList>({});
const histories = new Map<string, Trouble[]>();
const timers = new Map<string, number>();

/** Keep it off, also after a restart. */
export const blockEffect = (hash: string, why: string): void =>
	off.update((list) => turnOff(list, hash, why));
/** It can't run here and now, for example because it does not compile. */
export const failEffect = (hash: string, why: string): void =>
	failed.update((list) => turnOff(list, hash, why));

const resume = (hash: string): void => {
	clearTimeout(timers.get(hash));
	timers.delete(hash);
	resting.update((list) => turnOn(list, hash));
};
function rest(hash: string, until: number): void {
	clearTimeout(timers.get(hash));
	timers.set(
		hash,
		window.setTimeout(() => resume(hash), until - Date.now())
	);
}
document.addEventListener('visibilitychange', () => {
	if (document.hidden) return;
	for (const hash of [...timers.keys()]) {
		const verdict = judge('seen', Date.now(), histories.get(hash)!);
		if (verdict.do === 'pause') rest(hash, verdict.until);
		else resume(hash);
	}
});

/** It ran into trouble while it was drawn: rest it, or keep it off when that is not the first time.
 * `store` = also after a restart. */
export function reportTrouble(hash: string, event: TroubleEvent, why: string, store = true): void {
	const history = histories.get(hash) ?? [];
	const at = Date.now();
	const verdict = judge(event, at, history);
	if (verdict.do === 'pause') {
		if (verdict.until !== history.at(-1)?.until)
			histories.set(hash, [...history, { event, at, until: verdict.until }].slice(-10));
		resting.update((list) => turnOff(list, hash, `${why} It tries again by itself.`));
		rest(hash, verdict.until);
	} else (store ? blockEffect : failEffect)(hash, `${why} That happened twice in a minute.`);
}
export function retryEffect(hash: string): void {
	histories.delete(hash);
	resume(hash);
	failed.update((list) => turnOn(list, hash));
	off.update((list) => turnOn(list, hash));
}
/** Why it is off until someone acts. */
export const effectBlocked = (hash: string): string | undefined =>
	off.getSnapshot()[hash] ?? failed.getSnapshot()[hash];
/** Why it is off right now. */
export const effectProblem = (hash: string): string | undefined =>
	effectBlocked(hash) ?? resting.getSnapshot()[hash];
export function useEffectProblem(hash: string): string | undefined {
	const [stored, here, now] = [useStore(off), useStore(failed), useStore(resting)];
	return stored[hash] ?? here[hash] ?? now[hash];
}

// A program that hangs the whole app never gets to report it. So its hash is written down before it is
// tried, once per window, and what is still there on the next start was the last thing that ran.
const trialKey = (window: string) => `widgetsack.effects.trial.${window}`;
export function beginTrial(window: string, hash: string): void {
	localStorage.setItem(trialKey(window), hash);
}
export function endTrial(window: string): void {
	localStorage.removeItem(trialKey(window));
}
export function blockUnfinishedTrial(window: string): void {
	const hash = localStorage.getItem(trialKey(window));
	if (!hash) return;
	endTrial(window);
	blockEffect(hash, 'Widgetsack stopped while it was being tried.');
}
