import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { expect, it, vi } from 'vitest';
import ErrorBoundary from './ErrorBoundary';
import OpensWhole, { useHold } from './OpensWhole';
import { settingsPane } from './settingsPane';

const Form = () => <p>form</p>;

it('shows at once when it was fetched before', async () => {
	const load = vi.fn(() => Promise.resolve({ default: Form }));
	const Pane = settingsPane(load);
	await Pane.preload();
	render(<Pane />);
	expect(screen.getByText('form')).toBeVisible();
	expect(load).toHaveBeenCalledOnce();
});

it('fetches when it is opened first, and says what went wrong', async () => {
	const Pane = settingsPane(() => Promise.resolve({ default: Form }));
	render(<Pane />);
	expect(screen.getByText('Loading the settings…')).toBeVisible();
	expect(await screen.findByText('form')).toBeVisible();

	const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const Broken = settingsPane(() => Promise.reject(new Error('offline')));
	render(
		<ErrorBoundary label="settings">
			<Broken />
		</ErrorBoundary>
	);
	await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('offline'));
	quiet.mockRestore();
});

it('stays hidden until what it shows has been read too', async () => {
	let read: (() => void) | undefined;
	function Reads() {
		const hold = useHold();
		useEffect(() => {
			read = hold();
		}, [hold]);
		return <Form />;
	}
	const Pane = settingsPane(() => Promise.resolve({ default: Reads }));
	render(
		<OpensWhole>
			<Pane />
		</OpensWhole>
	);
	expect(await screen.findByText('form')).not.toBeVisible();
	await waitFor(() => expect(read).toBeDefined());
	act(() => read!());
	expect(screen.getByText('form')).toBeVisible();
});
