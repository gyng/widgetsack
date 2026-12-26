import { useContext, type ReactNode } from 'react';
import { SetupContext } from '../setupContext';
import './SetupLink.css';

/** What to set up first. On the desktop it leads to the plugin's page in Studio. */
export default function SetupLink({ plugin, children }: { plugin?: string; children: ReactNode }) {
	const open = useContext(SetupContext);
	if (!open || !plugin) return <>{children}</>;
	return (
		<button type="button" className="setup-link" data-setup={plugin} onClick={() => open(plugin)}>
			{children}
		</button>
	);
}
