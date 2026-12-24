import { useEffect, useState } from 'react';
import { isAutostartEnabled, setAutostart } from '../overlay';
import { desktopWords, isMacWebview } from '../core/platform';
import { Field, Note, Switch } from '../studio/kit';

// "Open at login", in Settings and the welcome. Reads the OS state on mount,
// toggles optimistically, then reconciles with the RE-READ state the helper returns — and when the
// write failed (a denied registry write, no plugin off-Windows, …) shows the reason under the box
// instead of silently reverting the tick.
export default function LaunchAtLogin() {
	const [enabled, setEnabled] = useState<boolean | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		isAutostartEnabled().then((r) => {
			if (!alive) return;
			setEnabled(r.enabled);
			setError(r.error);
		});
		return () => {
			alive = false;
		};
	}, []);
	const onToggle = async (next: boolean) => {
		setEnabled(next); // optimistic
		setError(null);
		const r = await setAutostart(next);
		setEnabled(r.enabled); // the re-read state: a denied write reverts the tick
		setError(r.error);
	};
	return (
		<>
			<Field label="Open at login" help={desktopWords(isMacWebview(navigator.userAgent)).login}>
				<Switch
					checked={enabled ?? false}
					disabled={enabled === null}
					onChange={(e) => void onToggle(e.currentTarget.checked)}
				/>
			</Field>
			{error && <Note tone="error">Couldn’t change Open at login: {error}</Note>}
		</>
	);
}
