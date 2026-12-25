import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Loading } from '../studio/kit';
import { useHold } from './OpensWhole';

/** A settings panel in a file of its own, which can be fetched before it is opened. Once it is here it
 *  shows at once: `lazy` would first show nothing, and React keeps that up for 300 ms. */
export function settingsPane(load: () => Promise<{ default: ComponentType }>) {
	let Here: ComponentType | undefined;
	const preload = async () => {
		Here ??= (await load()).default;
	};
	function SettingsPane() {
		const hold = useHold();
		const [state, setState] = useState<{ done: boolean; error?: unknown }>({ done: !!Here });
		const release = useRef(() => {});
		useEffect(() => {
			// Only once the panel is in: its own effects, which ran before this one, hold it further.
			if (state.done) return release.current();
			release.current = hold();
			preload().then(
				() => setState({ done: true }),
				(error: unknown) => setState({ done: true, error })
			);
		}, [hold, state.done]);
		if (state.error) throw state.error;
		return Here ? <Here /> : <Loading>the settings</Loading>;
	}
	return Object.assign(SettingsPane, { preload });
}
