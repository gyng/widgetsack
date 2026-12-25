// The stocks plugin's settings pane (studio → Plugins → Stocks). A container (AGENTS.md §6): owns the
// symbol/interval form and drives the Tauri commands via stocks-commands.ts. The live badge reads the
// `stocks.status` telemetry sample through the hub (reusing the HA status→badge mapping). Below the
// form, the configured symbols' bindable `stocks.<SYMBOL>.*` ids are listed with copy-id.
import { useEffect, useState } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import {
	saveStocksConfig,
	stocksConfigStatus,
	stocksConnect,
	stocksReconnect
} from './stocks-commands';
import { refreshStocksCatalog, stocksSource } from './stocks-source';
import { parseSymbols } from './stocks-symbols';
import TokenListField from './TokenListField';
import { Actions, Field, Input, Note } from '../../studio/kit';
import { CopyLine, Lines, SubSection } from '../settingsRows';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

export default function StocksSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'stocks.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [symbols, setSymbols] = useState<string[]>([]);
	const [pollSeconds, setPollSeconds] = useState(60);
	const { saving, saved, error: saveError, invalidate, capture, save } = useSettingsOperations();

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		stocksConnect().catch(() => undefined);
		stocksConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setSymbols(s.symbols);
				setPollSeconds(s.pollSeconds);
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	const dirtied = invalidate;
	const canSubmit = !saving;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!canSubmit) return;
		await save(async () => {
			await saveStocksConfig({ provider: 'yahoo', symbols, pollSeconds });
			await stocksReconnect();
			await refreshStocksCatalog();
		});
	};
	const ids = stocksSource.catalogEntries?.() ?? [];

	return (
		<>
			<ConnectionStatus raw={statusText} />
			<TokenListField
				label="Tickers"
				values={symbols}
				onChange={(next) => {
					setSymbols(next);
					dirtied();
				}}
				parse={parseSymbols}
				placeholder="AAPL, BTC-USD, ^GSPC"
			/>
			<Field label="Refresh, seconds">
				<Input
					type="number"
					min={15}
					max={3600}
					step={5}
					value={pollSeconds}
					onChange={(e) => {
						setPollSeconds(Number(e.currentTarget.value) || 60);
						dirtied();
					}}
				/>
			</Field>
			<Note>
				Quotes come from Yahoo Finance. The service is unofficial, so it can slow down or stop.
				Updates pause while no ticker is on screen.
			</Note>
			<Actions>
				<SaveAction saving={saving} disabled={!canSubmit} onClick={onSave} />
			</Actions>
			<Feedback saved={saved} error={saveError} />
			<SubSection title="Sensors">
				{symbols.length ? (
					<Lines aria-label="Stock sensors" scroll>
						{ids.map((e) => (
							<CopyLine key={e.id} id={e.id} name={e.label ?? e.id} meta={e.id} />
						))}
					</Lines>
				) : (
					<Note>No tickers yet. Add one above and save.</Note>
				)}
			</SubSection>
		</>
	);
}
