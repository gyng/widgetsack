import { useContext, type ReactNode } from 'react';
import { SetupContext, WidgetIdContext } from '../setupContext';
import './SetupLink.css';

/** What to set up first. On the desktop it leads there in Studio: to the page of `plugin`, or without
 * one to the properties of this widget. */
export default function SetupLink({ plugin, children }: { plugin?: string; children: ReactNode }) {
	const open = useContext(SetupContext);
	const widget = useContext(WidgetIdContext);
	const target = plugin ? { plugin } : widget ? { widget } : null;
	if (!open || !target) return <>{children}</>;
	return (
		<button type="button" className="setup-link" data-setup="" onClick={() => open(target)}>
			{children}
		</button>
	);
}
