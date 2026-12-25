// macOS: Claude usage needs Claude Code's login, which is in the Keychain. Off until the user turns it on;
// macOS then asks them too (claude_keychain_macos.rs).
import { useEffect, useState } from 'react';
import { getAppPrefs, setClaudeKeychain } from '../appUpdate';
import { Field, Label, Note, Switch } from '../studio/kit';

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
		} catch (err) {
			setError(String(err));
		}
		setBusy(false);
	};
	return (
		<>
			<Label>AI usage</Label>
			<Field
				label="Claude usage"
				help="Reads Claude Code’s login from the Keychain, and never changes it. macOS asks you first: choose Always Allow."
			>
				<Switch
					checked={on ?? false}
					disabled={on === null || busy}
					onChange={(e) => void change(e.currentTarget.checked)}
				/>
			</Field>
			{busy && <Note>Waiting for macOS…</Note>}
			{error && <Note tone="error">{error}</Note>}
		</>
	);
}
