import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createTelemetryHub } from '../core/telemetry';
import type { Plugin } from '../widgets/plugin';
import { paletteSetup } from './paletteSetup';

it('offers setup in the groups of plugins that need it, and in no other', () => {
	const onConfigure = vi.fn();
	const plugins = [
		{ id: 'home-assistant', name: 'Home Assistant', statusSensor: 'ha.status' },
		{ id: 'weather', name: 'Weather' },
		{ id: 'ai-provider', name: 'AI Provider' }
	] as Plugin[];
	const setup = paletteSetup(plugins, createTelemetryHub(), onConfigure);
	expect(Object.keys(setup)).toEqual(['Home Assistant', 'AI']);
	render(<>{setup.AI}</>);
	fireEvent.click(screen.getByRole('button', { name: 'Set up provider' }));
	expect(onConfigure).toHaveBeenCalledWith('ai-provider');
});
