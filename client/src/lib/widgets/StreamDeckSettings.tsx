// Settings → Stream Deck: install the plugin (streamdeck/) and let it connect.
import { useEffect, useState } from 'react';
import { errorText } from '../core/errorText';
import { getAppPrefs } from '../appUpdate';
import { installStreamDeckPlugin, setStreamDeck } from '../bridge/streamDeck';
import { Action, Actions, Field, Note, Switch } from '../studio/kit';

export default function StreamDeckSettings() {
	// Null: not read yet.
	const [on, setOn] = useState<boolean | null>(null);
	const [busy, setBusy] = useState(false);
	const [opened, setOpened] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let current = true;
		void getAppPrefs().then((prefs) => {
			if (current) setOn((was) => was ?? prefs.stream_deck);
		});
		return () => {
			current = false;
		};
	}, []);
	const run = async (work: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await work();
		} catch (failure) {
			setError(errorText(failure));
		}
		setBusy(false);
	};
	const install = async () => {
		setOpened(false);
		await installStreamDeckPlugin();
		setOpened(true);
		// Installing it is asking for it to work.
		setOn(await setStreamDeck(true));
	};
	return (
		<>
			<Note>
				Control music, volume, monitor brightness, layouts and Keep awake from the keys and dials of
				an Elgato Stream Deck.
			</Note>
			<Actions>
				<Action disabled={busy} onClick={() => void run(install)}>
					Install the plugin
				</Action>
			</Actions>
			{opened && (
				<div role="status">
					<Note>
						Confirm in the Stream Deck app, then drag widgetsack’s actions onto your keys and dials.
					</Note>
				</div>
			)}
			<Field
				label="Let the plugin connect"
				help="Only programs on this computer can reach it, with a key that is new each time widgetsack starts."
			>
				<Switch
					checked={on ?? false}
					disabled={busy || on === null}
					onChange={(event) => {
						const next = event.currentTarget.checked;
						void run(async () => setOn(await setStreamDeck(next)));
					}}
				/>
			</Field>
			{error && <Note tone="error">That didn’t work: {error}</Note>}
		</>
	);
}
