import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

// Mock the stocks command adapter (no backend). Spies so we can assert args + the save → disconnect
// → connect → refresh ordering. Yahoo is keyless, so nothing here is secret.
vi.mock('./stocks-commands', () => ({
	stocksConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			provider: 'yahoo',
			symbols: ['AAPL', 'BTC-USD'],
			pollSeconds: 90
		})
	),
	saveStocksConfig: vi.fn(() => Promise.resolve()),
	stocksConnect: vi.fn(() => Promise.resolve()),
	stocksReconnect: vi.fn(() => Promise.resolve())
}));
// Mock the source so the bindable-id list is deterministic and refreshStocksCatalog is observable.
vi.mock('./stocks-source', () => ({
	refreshStocksCatalog: vi.fn(() => Promise.resolve(['AAPL', 'BTC-USD'])),
	stocksSource: {
		catalogEntries: vi.fn(() => [
			{ id: 'stocks.AAPL.price', label: 'AAPL price' },
			{ id: 'stocks.AAPL.change', label: 'AAPL change', unit: '%' }
		])
	}
}));
vi.mock('../../overlay', () => ({ copyToClipboard: vi.fn(() => Promise.resolve(true)) }));

import StocksSettings from './StocksSettings';
import {
	saveStocksConfig,
	stocksConfigStatus,
	stocksConnect,
	stocksReconnect
} from './stocks-commands';
import { refreshStocksCatalog, stocksSource } from './stocks-source';
import { copyToClipboard } from '../../overlay';
import { renderWithHub } from '../testHub';

const renderPanel = () => renderWithHub(<StocksSettings />);

// Opens one of the form's nested sections.
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(stocksConfigStatus).mockResolvedValue({
		configured: true,
		provider: 'yahoo',
		symbols: ['AAPL', 'BTC-USD'],
		pollSeconds: 90
	});
});

describe('StocksSettings', () => {
	it('prefills the symbol chips + poll interval from stocks_config_status', async () => {
		const { findByLabelText, getByLabelText, container } = renderPanel();
		// Tickers arrive as chips in the TokenListField — each chip has a unique remove button
		// (the symbol names also appear in the help blurb, so target the chips directly).
		expect(await findByLabelText('Remove AAPL')).toBeTruthy();
		expect(getByLabelText('Remove BTC-USD')).toBeTruthy();
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		await waitFor(() => expect(poll.value).toBe('90'));
		// The live feed is started in the studio window for the badge.
		expect(stocksConnect).toHaveBeenCalled();
	});

	it('lists the bindable per-symbol sensor ids', async () => {
		const { findByText, getByText } = renderPanel();
		await findByText('AAPL');
		open(/^Sensors/);
		expect(getByText('AAPL price')).toBeTruthy();
		expect(getByText('stocks.AAPL.price')).toBeTruthy();
		expect(getByText('stocks.AAPL.change')).toBeTruthy();
	});

	it('adds a ticker chip via the token field and removes it', async () => {
		const { findByText, getByLabelText, queryByText } = renderPanel();
		await findByText('AAPL'); // wait for prefill
		const add = getByLabelText('Add Tickers') as HTMLInputElement;
		fireEvent.change(add, { target: { value: 'msft' } });
		fireEvent.keyDown(add, { key: 'Enter' });
		// parseSymbols upper-cases, so the chip shows MSFT.
		expect(await findByText('MSFT')).toBeTruthy();
		fireEvent.click(getByLabelText('Remove MSFT'));
		expect(queryByText('MSFT')).toBeNull();
	});

	it('saves the symbols + interval then restarts in order (save → restart → refresh)', async () => {
		const { getByText, findByText } = renderPanel();
		await findByText('AAPL'); // wait for prefill
		fireEvent.click(getByText('Save'));

		await waitFor(() =>
			expect(saveStocksConfig).toHaveBeenCalledWith({
				provider: 'yahoo',
				symbols: ['AAPL', 'BTC-USD'],
				pollSeconds: 90
			})
		);
		await waitFor(() => expect(stocksReconnect).toHaveBeenCalled());
		await waitFor(() => expect(refreshStocksCatalog).toHaveBeenCalled());
		const save = vi.mocked(saveStocksConfig).mock.invocationCallOrder[0];
		const restart = vi.mocked(stocksReconnect).mock.invocationCallOrder[0];

		const refresh = vi.mocked(refreshStocksCatalog).mock.invocationCallOrder.at(-1) as number;
		expect(save).toBeLessThan(restart);

		expect(restart).toBeLessThan(refresh);
		expect(await findByText('Saved')).toBeTruthy();
	});

	it('copies a bindable sensor id', async () => {
		const { findByText, getByLabelText } = renderPanel();
		await findByText('AAPL');
		open(/^Sensors/);
		fireEvent.click(getByLabelText('Copy sensor id stocks.AAPL.price'));
		expect(copyToClipboard).toHaveBeenCalledWith('stocks.AAPL.price');
	});

	it('shows the empty-symbols hint when no tickers are configured', async () => {
		vi.mocked(stocksConfigStatus).mockResolvedValueOnce({
			configured: false,
			provider: 'yahoo',
			symbols: [],
			pollSeconds: 60
		});
		const { findByText } = renderPanel();
		await act(async () => {});
		open(/^Sensors/);
		expect(await findByText(/No tickers yet/)).toBeTruthy();
	});

	it('falls back to a 60s poll when the interval field is cleared', async () => {
		const { container, getByText, findByText } = renderPanel();
		await findByText('AAPL'); // wait for prefill
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		fireEvent.change(poll, { target: { value: '' } }); // Number('') → 0 → the || 60 fallback
		fireEvent.click(getByText('Save'));
		await waitFor(() =>
			expect(saveStocksConfig).toHaveBeenCalledWith(expect.objectContaining({ pollSeconds: 60 }))
		);
	});

	it('falls back to the id when a catalog entry has no label', async () => {
		vi.mocked(stocksSource.catalogEntries!).mockReturnValue([{ id: 'stocks.MSFT.price' }]);
		const { findByText } = renderPanel();
		// The label-less entry renders its id as the name (e.label ?? e.id).
		await findByText('AAPL');
		open(/^Sensors/);
		expect(
			screen.getByRole('button', { name: 'Copy sensor id stocks.MSFT.price' })
		).toHaveTextContent('stocks.MSFT.price');
	});

	it('renders an empty sensor list when the source exposes no catalog', async () => {
		// A source without catalogEntries is legal (the field is optional) — the panel's `?? []`
		// degrades to an empty id list rather than crashing.
		const src = stocksSource as { catalogEntries?: () => { id: string; label?: string }[] };
		const orig = src.catalogEntries;
		src.catalogEntries = undefined;
		try {
			const { findByLabelText, queryAllByRole } = renderPanel();
			await findByLabelText('Remove AAPL'); // prefill: symbols present but no catalog ids
			open(/^Sensors/);
			expect(queryAllByRole('button', { name: /Copy sensor id/ })).toHaveLength(0);
		} finally {
			src.catalogEntries = orig;
		}
	});
});
