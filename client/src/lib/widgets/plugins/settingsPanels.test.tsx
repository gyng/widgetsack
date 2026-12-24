import { render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import { createTelemetryHub } from '../../core/telemetry';
import { listPlugins } from '../plugin';
import { TelemetryHubContext } from '../telemetryContext';
import { registerBuiltinPlugins } from '.';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<object>()),
	invoke: () => new Promise(() => undefined) // still reading what is configured
}));

registerBuiltinPlugins();

it.each(listPlugins().map((plugin) => [plugin.name, plugin.settings!]))(
	'the settings of %s load when they are opened',
	async (_name, Settings) => {
		const { container } = render(
			<TelemetryHubContext.Provider value={createTelemetryHub()}>
				<Suspense fallback="loading">
					<Settings />
				</Suspense>
			</TelemetryHubContext.Provider>
		);
		expect(screen.getByText('loading')).toBeTruthy();
		await waitFor(() => expect(container.textContent).not.toMatch(/^loading/));
		expect(container.childElementCount).toBeGreaterThan(0);
	}
);
