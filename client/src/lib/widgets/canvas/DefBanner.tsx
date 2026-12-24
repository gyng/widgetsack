import type { ReactNode } from 'react';

/** Over the stage while a custom widget is open on it. */
export default function DefBanner({
	doing,
	name,
	size,
	usage,
	children
}: {
	doing: 'Editing' | 'Previewing';
	name: string;
	size: { w: number; h: number };
	usage?: string;
	/** The ways out. */
	children: ReactNode;
}) {
	return (
		<div className="st def-banner" data-preview={doing === 'Previewing' || undefined}>
			<span>
				{doing} {name}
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
