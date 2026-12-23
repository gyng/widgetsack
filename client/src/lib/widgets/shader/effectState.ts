// Which effects are off, and why. What broke the graphics card or stayed too slow is stored, so every
// window and the next start leave it alone; a compile error only counts for this session. Editing an
// effect gives it a new hash, and so a clean slate.
import { createStore, useStore } from '../../../stores/createStore';
import { createPersistedStore } from '../../../stores/persist';
import { parseOffList, turnOff, turnOn, type OffList } from '../../core/effectGuard';

const off = createPersistedStore<OffList>('widgetsack.effects.off', parseOffList);
const failed = createStore<OffList>({});

/** Keep it off, also after a restart. */
export const blockEffect = (hash: string, why: string): void =>
	off.update((list) => turnOff(list, hash, why));
/** It can't run here and now, for example because it does not compile. */
export const failEffect = (hash: string, why: string): void =>
	failed.update((list) => turnOff(list, hash, why));
export function retryEffect(hash: string): void {
	failed.update((list) => turnOn(list, hash));
	off.update((list) => turnOn(list, hash));
}
export const effectProblem = (hash: string): string | undefined =>
	off.getSnapshot()[hash] ?? failed.getSnapshot()[hash];
export function useEffectProblem(hash: string): string | undefined {
	const [stored, here] = [useStore(off), useStore(failed)];
	return stored[hash] ?? here[hash];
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
