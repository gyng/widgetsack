// A failed first read of widgets.json leaves the seed layout with no saved baseline, so nothing is
// written until a read succeeds: keep trying in the background, less and less often.
import type { disposalScope } from '../../core/disposalScope';

const RETRY_MS = [1000, 3000, 10_000, 30_000];

/** Call `retry` until it resolves to anything but `false`. Resolves whether it did, before disposal. */
export async function retryLoad(
	scope: ReturnType<typeof disposalScope>,
	retry: () => Promise<boolean | void>
): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout>;
	let release: (() => void) | undefined;
	scope.add(() => {
		clearTimeout(timer);
		release?.();
	});
	for (let attempt = 0; !scope.disposed; attempt++) {
		await new Promise<void>((resolve) => {
			release = resolve;
			timer = setTimeout(resolve, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
		});
		if (scope.disposed) return false;
		if ((await retry()) !== false) return !scope.disposed;
	}
	return false;
}
