import { useRef, useState, type KeyboardEvent } from 'react';
import { Input } from './kit';

// An inline name field: commits on Enter / blur (a blank commit is the hook's no-op), cancels on
// Escape. `key` it on the name so an external rename (undo) re-seeds the draft.
export default function InlineName({
	name,
	ariaLabel,
	autoFocus,
	onCommit,
	onDone
}: {
	name: string;
	ariaLabel: string;
	autoFocus?: boolean;
	onCommit: (name: string) => void;
	/** Called after a commit or a cancel (a row field closes itself; the header field stays). */
	onDone?: (byKey: boolean) => void;
}) {
	const [draft, setDraft] = useState(name);
	const byKey = useRef(false);
	const commit = () => {
		if (draft.trim() && draft.trim() !== name) onCommit(draft);
		onDone?.(byKey.current);
		byKey.current = false;
	};
	const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			byKey.current = true;
			e.currentTarget.blur(); // → onBlur commits once
		} else if (e.key === 'Escape') {
			e.preventDefault();
			setDraft(name);
			onDone?.(true);
		}
	};
	return (
		<Input
			value={draft}
			aria-label={ariaLabel}
			autoFocus={autoFocus}
			onChange={(e) => setDraft(e.currentTarget.value)}
			onKeyDown={onKey}
			onBlur={commit}
		/>
	);
}
