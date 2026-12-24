import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import * as React from 'react';
import { afterEach } from 'vitest';

// Waits end as soon as they are met; the default second is too short when the machine is busy.
configure({ asyncUtilTimeout: 10_000 });

// Two costs that were a seventh of the CPU time of the large panels, and that no test looks at. Both
// reach into internals, and do nothing should a new version rename those.
//
// Development React captures an Error for every element it creates, to name the owner in warnings. It
// stops by itself once this counter is high.
const react = (React as unknown as Record<string, object | undefined>)
	.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
if (react && 'recentlyCreatedOwnerStacks' in react)
	Object.defineProperty(react, 'recentlyCreatedOwnerStacks', {
		get: () => Infinity,
		set: () => {}
	});

// Every read of a computed style (role queries read two per element) makes happy-dom copy all of its
// properties with structuredClone. They are flat records, which a plain copy handles much faster.
type StyleProperties = { properties: Record<string, object>; definedPropertyNames: object };
const computed = window.getComputedStyle(document.documentElement);
const managerOf = Object.getOwnPropertySymbols(
	Object.getPrototypeOf(Object.getPrototypeOf(computed)) ?? {}
)
	.concat(Object.getOwnPropertySymbols(Object.getPrototypeOf(computed)))
	.find((symbol) => symbol.description === 'getPropertyManager');
if (managerOf) {
	const manager = (computed as unknown as Record<symbol, () => StyleProperties>)[managerOf]();
	const prototype = Object.getPrototypeOf(manager);
	if ('clone' in prototype)
		prototype.clone = function (this: StyleProperties) {
			const copy = new prototype.constructor() as StyleProperties;
			for (const name in this.properties) copy.properties[name] = { ...this.properties[name] };
			copy.definedPropertyNames = { ...this.definedPropertyNames };
			return copy;
		};
}

// happy-dom (bumped to v20) no longer implements the window dialog methods that browsers and the
// previous test env provided. Define no-op defaults so component code that calls them doesn't throw
// and tests can `vi.spyOn(window, 'prompt' | 'confirm' | 'alert')` (spyOn needs the property to exist).
window.prompt ??= () => null;
window.confirm ??= () => false;
window.alert ??= () => {};

// Vitest's happy-dom adapter does not expose Storage on every supported Node runtime (notably Node
// 26). Real webviews do; use a faithful in-memory seam only when the environment omitted it.
const memoryStorage = (): Storage => {
	const values = new Map<string, string>();
	return {
		get length() {
			return values.size;
		},
		clear: () => values.clear(),
		getItem: (key) => values.get(key) ?? null,
		key: (index) => [...values.keys()][index] ?? null,
		removeItem: (key) => values.delete(key),
		setItem: (key, value) => values.set(key, String(value))
	};
};
globalThis.localStorage ??= window.localStorage ?? memoryStorage();
globalThis.sessionStorage ??= window.sessionStorage ?? memoryStorage();

// Iframes are DOM attributes in unit tests, not network integrations. Disable happy-dom child-frame
// navigation globally so every iframe test stays offline and teardown has no aborted-fetch noise.
// happy-dom 21 also gates iframe page loading behind `enableIframePageLoading` and logs a
// NotSupportedError for every blocked `src`; opt in so the (disabled) navigation guard is what keeps
// iframes offline, silently, as before.
const happy = (
	window as unknown as {
		happyDOM?: {
			settings?: {
				enableIframePageLoading?: boolean;
				navigation?: { disableChildFrameNavigation?: boolean };
			};
		};
	}
).happyDOM;
if (happy?.settings?.navigation) {
	happy.settings.navigation.disableChildFrameNavigation = true;
	happy.settings.enableIframePageLoading = true;
}

// Unmount React trees + reset jsdom between tests (RTL doesn't auto-cleanup with globals).
afterEach(() => cleanup());
