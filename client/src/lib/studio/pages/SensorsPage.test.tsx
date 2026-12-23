import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createTelemetryHub } from '../../core/telemetry';
import SensorsPage from './SensorsPage';

it('shows the title and a filterable, grouped list', () => {
	render(<SensorsPage hub={createTelemetryHub()} ids={['cpu.total']} groupFor={() => 'System'} />);
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sensors');
	expect(screen.getByRole('searchbox', { name: 'Filter sensors' })).toBeVisible();
	expect(screen.getByRole('button', { name: 'System 1' })).toHaveAttribute('aria-expanded', 'true');
	expect(screen.getByText('cpu.total')).toBeVisible();
});
