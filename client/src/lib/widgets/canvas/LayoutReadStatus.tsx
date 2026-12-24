/** Shown in an editor while widgets.json can't be read: it tries again by itself, and Retry does so now. */
export default function LayoutReadStatus({
	loaded,
	onRetry
}: {
	/** A layout was read before; that one still shows. */
	loaded: boolean;
	onRetry: () => void;
}) {
	return (
		<div className="layout-read-status" role="alert">
			<span>
				{loaded
					? 'Saved layout temporarily unavailable. Your current layout and edits are preserved.'
					: 'Waiting for widgets.json. Saving is paused until the layout loads.'}
			</span>
			<button type="button" onClick={onRetry}>
				Retry
			</button>
		</div>
	);
}
