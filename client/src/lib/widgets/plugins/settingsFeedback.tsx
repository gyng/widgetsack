// What every plugin settings form says back: the live connection state, and how the last save or test
// went. Presentational; the forms own the state through useSettingsOperations.
import { Action, Note } from '../../studio/kit';
import { haStatusBadge } from '../../core/haStatus';

export type TestState =
	| { kind: 'idle' }
	| { kind: 'ok'; msg: string }
	| { kind: 'err'; msg: string };

/** The plugin's row already shows its status, so this only announces changes. A rejected token is the
 *  exception: the row can't say what to do about it. */
export function ConnectionStatus({ raw }: { raw: string | null }) {
	const { label } = haStatusBadge(raw);
	return (
		<>
			<p className="sr-only" aria-live="polite">
				{label}
			</p>
			{raw === 'auth_failed' && <Note tone="error">{label}</Note>}
		</>
	);
}

export function SaveAction({
	label = 'Save',
	busyLabel = 'Saving…',
	saving,
	disabled,
	onClick
}: {
	label?: string;
	busyLabel?: string;
	saving: boolean;
	disabled: boolean;
	onClick: () => void;
}) {
	return (
		<Action onClick={onClick} disabled={disabled} aria-busy={saving}>
			{saving ? busyLabel : label}
		</Action>
	);
}

export function Feedback({
	saved,
	error,
	test = { kind: 'idle' }
}: {
	saved: boolean;
	error: string | null;
	test?: TestState;
}) {
	return (
		<>
			<div aria-live="polite">
				{saved && <Note tone="ok">Saved</Note>}
				{test.kind === 'ok' && <Note tone="ok">{test.msg}</Note>}
			</div>
			{error && <Note tone="error">Couldn’t save: {error}</Note>}
			{test.kind === 'err' && <Note tone="error">{test.msg}</Note>}
		</>
	);
}
