// The icons of some targets, each asked for once per window (bridge/apps.ts).
import { useEffect, useState } from 'react';
import { appIcon } from '../bridge/apps';
import { isWebPage } from '../core/launcher';

const known = new Map<string, Promise<string | null>>();
const iconOf = (target: string): Promise<string | null> => {
	if (isWebPage(target) || !target.trim()) return Promise.resolve(null);
	const asked = known.get(target);
	if (asked) return asked;
	const icon = appIcon(target);
	known.set(target, icon);
	// Without one it is asked for again the next time: an app can be installed later.
	void icon.then((found) => found ?? known.delete(target));
	return icon;
};

export function useAppIcons(targets: readonly string[]): Record<string, string | null> {
	const [icons, setIcons] = useState<Record<string, string | null>>({});
	const wanted = JSON.stringify(targets);
	useEffect(() => {
		let current = true;
		for (const target of JSON.parse(wanted) as string[])
			void iconOf(target).then((icon) => {
				if (current) setIcons((all) => ({ ...all, [target]: icon }));
			});
		return () => {
			current = false;
		};
	}, [wanted]);
	return icons;
}
