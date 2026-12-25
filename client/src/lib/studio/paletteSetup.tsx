// What the widget catalog shows in the groups of plugins whose widgets stay empty until they are set up.
import type { ReactNode } from 'react';
import type { TelemetryHub } from '../core/telemetry';
import PalettePluginSetup from '../widgets/PalettePluginSetup';
import type { Plugin } from '../widgets/plugin';

const NEED_SETUP: Record<string, { group: string; action?: string }> = {
	'home-assistant': { group: 'Home Assistant' },
	'ai-provider': { group: 'AI', action: 'Set up provider' }
};

export const paletteSetup = (
	plugins: Plugin[],
	hub: TelemetryHub,
	onConfigure: (pluginId: string) => void
): Record<string, ReactNode> =>
	Object.fromEntries(
		plugins
			.filter((plugin) => plugin.id in NEED_SETUP)
			.map((plugin) => [
				NEED_SETUP[plugin.id].group,
				<PalettePluginSetup
					key={plugin.id}
					hub={hub}
					id={plugin.id}
					name={plugin.name}
					sensor={plugin.statusSensor ?? ''}
					action={NEED_SETUP[plugin.id].action}
					onConfigure={onConfigure}
				/>
			])
	);
