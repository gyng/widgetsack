import { useEffect, useRef, useState } from 'react';
import type { WidgetInstance } from '../../core/layoutTree';

type Config = Record<string, unknown>;

/** Throws unless `text` is a JSON object: anything else would leave the widget without settings. */
function parseConfig(text: string): Config {
	const parsed: unknown = JSON.parse(text);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
		throw new Error('Not an object');
	return parsed as Config;
}

/**
 * The raw config JSON of the selected widget. It follows the config, so a commit here can never undo
 * an edit made in a field. A draft belongs to the widget it was typed for: selecting another widget
 * happens on pointer down, before the box blurs, so the switch commits the draft to its own widget.
 */
export function useConfigDraft(
	widget: WidgetInstance | null,
	onCommit: (widgetId: string, config: Config) => void
) {
	const print = () => (widget ? JSON.stringify(widget.config, null, 2) : '');
	const [text, setText] = useState(print);
	const [error, setError] = useState(false);
	const owner = useRef<string | null>(null);
	const latest = useRef({ text, onCommit });
	useEffect(() => {
		latest.current = { text, onCommit };
	});
	const id = widget?.id;
	useEffect(
		() => () => {
			// Runs before the mirror above, so `latest` still holds this widget's draft.
			if (owner.current === null || owner.current !== id) return;
			owner.current = null;
			try {
				latest.current.onCommit(id, parseConfig(latest.current.text));
			} catch {
				// Not a valid config: there is nothing to commit.
			}
		},
		[id]
	);
	const [shown, setShown] = useState(widget?.config);
	if (widget?.config !== shown) {
		setShown(widget?.config);
		setText(print());
		setError(false);
	}
	return {
		text,
		error,
		edit: (next: string) => {
			owner.current = id!;
			setText(next);
		},
		commit: () => {
			// Nothing typed since the last commit: another patch would only add an empty undo step.
			if (owner.current === null) return;
			try {
				const config = parseConfig(text);
				setError(false);
				owner.current = null;
				onCommit(id!, config);
			} catch {
				setError(true);
			}
		}
	};
}
