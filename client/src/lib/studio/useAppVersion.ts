import { getVersion } from '@tauri-apps/api/app';
import { useEffect, useState } from 'react';

/** The version of the app, once it is known. */
export function useAppVersion(): string | null {
	const [version, setVersion] = useState<string | null>(null);
	useEffect(() => {
		getVersion()
			.then(setVersion)
			.catch(() => undefined);
	}, []);
	return version;
}
