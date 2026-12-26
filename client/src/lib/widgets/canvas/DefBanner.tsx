import type { ReactNode } from 'react';

/** Over the stage while a custom widget is open on it. */
export default function DefBanner({
	previewing,
	name,
	size,
	usage,
	children
}: {
	/** Only looked at, not edited. */
	previewing?: boolean;
	name: string;
	size: { w: number; h: number };
	usage?: string;
	/** The ways out. */
	children: ReactNode;
}) {
	return (
		<div className="st def-banner" data-preview={previewing || undefined}>
			<span>
				{previewing ? `Previewing ${name}` : `Editing ${name}`}
				<span className="st-mute">
					{' '}
					· {size.w}×{size.h}
					{usage && ` · ${usage}`}
				</span>
			</span>
			{children}
		</div>
	);
}
