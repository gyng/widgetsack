// The small buttons of the AI widgets.
import { type ComponentProps, useEffect, useState } from 'react';
import Icon from '../Icon';

type Props = { label: string; icon: string } & ComponentProps<'button'>;

export default function IconButton({ label, icon, ...rest }: Props) {
	return (
		<button type="button" title={label} aria-label={label} {...rest}>
			<Icon name={icon} />
		</button>
	);
}

/** Says whether it worked. */
export type OnCopy = (text: string) => Promise<boolean> | void;

const COPIED_MS = 2000;

/** Copies `text`, and says so for a moment. */
export function CopyButton({
	text,
	onCopy,
	...rest
}: { text: string; onCopy: OnCopy } & Omit<ComponentProps<'button'>, 'onCopy'>) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);
	return (
		<IconButton
			{...rest}
			label={copied ? 'Copied' : 'Copy'}
			icon={copied ? 'tick' : 'copy'}
			onClick={async () => setCopied((await onCopy(text)) === true)}
		/>
	);
}
