// macOS: Claude usage needs Claude Code's login, which is in the Keychain. Off until the user turns it on;
// macOS then asks them too (claude_keychain_macos.rs).
import { useEffect, useState } from 'react';
import { errorText } from '../core/errorText';
import { getAppPrefs, setClaudeKeychain } from '../appUpdate';
import { requestUsageRefresh } from './plugins/ai-usage-source';
import { Busy, Field, Label, Note, Switch } from '../studio/kit';

export default function ClaudeLogin() {
	const [on, setOn] = useState<boolean | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	useEffect(() => {
		let current = true;
		void getAppPrefs().then((prefs) => current && setOn(prefs.claude_keychain));
		return () => {
			current = false;
		};
	}, []);
	const change = async (next: boolean) => {
		setBusy(true);
		setError('');
		try {
			setOn(await setClaudeKeychain(next));
			requestUsageRefresh(); // the widgets that show it, now rather than at their next reading
		} catch (err) {
			setError(errorText(err));
		}
		setBusy(false);
	};
	return (
		<>
			<Label>AI usage</Label>
			<Field
				label="Claude usage"
				help="Reads Claude Code’s login from the Keychain, and never changes it. macOS asks you first: choose Always Allow. If your usage doesn’t show, open Claude Code in a terminal to renew its login."
			>
				<Switch
					checked={on ?? false}
					disabled={on === null || busy}
					onChange={(e) => void change(e.currentTarget.checked)}
				/>
			</Field>
			{busy && <Busy>Waiting for macOS…</Busy>}
			{error && <Note tone="error">{error}</Note>}
		</>
	);
}
