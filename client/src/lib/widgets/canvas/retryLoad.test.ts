import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { disposalScope } from '../../core/disposalScope';
import { retryLoad } from './retryLoad';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const newScope = () => disposalScope(() => undefined);

it('keeps retrying, less and less often, until a load succeeds', async () => {
	const retry = vi.fn(async () => false);
	const done = retryLoad(newScope(), retry);
	for (const [ms, calls] of [
		[1000, 1],
		[3000, 2],
		[10_000, 3],
		[60_000, 5] // every 30 s from here on
	]) {
		await vi.advanceTimersByTimeAsync(ms);
		expect(retry).toHaveBeenCalledTimes(calls);
	}
	retry.mockResolvedValue(true);
	await vi.advanceTimersByTimeAsync(60_000);
	expect(retry).toHaveBeenCalledTimes(6);
	expect(await done).toBe(true);
});

it('stops when its window goes away, whether waiting or loading', async () => {
	const gone = newScope();
	gone.dispose();
	const retry = vi.fn(async () => false);
	expect(await retryLoad(gone, retry)).toBe(false);

	const waiting = newScope();
	const first = retryLoad(waiting, retry);
	waiting.dispose();
	expect(await first).toBe(false);
	expect(retry).not.toHaveBeenCalled();

	const loading = newScope();
	const second = retryLoad(loading, async () => {
		loading.dispose();
		return false;
	});
	await vi.advanceTimersByTimeAsync(1000);
	expect(await second).toBe(false);
});
