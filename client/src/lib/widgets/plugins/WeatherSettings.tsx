// The Weather plugin's settings pane (studio → Plugins → Weather). A container (AGENTS.md §6): owns
// the form state, drives the Tauri commands via weather-commands.ts. Open-Meteo is keyless, so this is
// just a location + units + refresh form. The live badge reads the `weather.status` telemetry sample
// through the hub, the same path meters use.
import { useEffect, useState, type FormEvent } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import {
	findPlaces,
	type Place,
	weatherConfigStatus,
	saveWeatherConfig,
	weatherConnect,
	weatherReconnect
} from './weather-commands';
import { Action, Actions, Field, Input, Item, Note } from '../../studio/kit';
import Select from '../Select';
import { ConnectionStatus, Feedback, SaveAction } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

const UNITS = [
	{ value: 'celsius', label: 'Celsius, km/h' },
	{ value: 'fahrenheit', label: 'Fahrenheit, mph' }
];

export default function WeatherSettings() {
	const hub = useTelemetryHub();
	const status = useSensor(hub, 'weather.status');
	const statusText = status.value?.kind === 'text' ? status.value.value : null;

	const [lat, setLat] = useState('');
	const [lon, setLon] = useState('');
	const [unit, setUnit] = useState('celsius');
	const [poll, setPoll] = useState(15); // minutes (the backend stores seconds)
	const [query, setQuery] = useState('');
	const [places, setPlaces] = useState<Place[] | null>(null);
	const [finding, setFinding] = useState(false);
	const [findError, setFindError] = useState('');
	const { saving, saved, error: saveError, invalidate, capture, save } = useSettingsOperations();

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		weatherConnect().catch(() => undefined);
		weatherConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setLat(s.latitude ? String(s.latitude) : '');
				setLon(s.longitude ? String(s.longitude) : '');
				setUnit(s.unit || 'celsius');
				setPoll(Math.round((s.pollSeconds || 900) / 60));
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	const latN = parseFloat(lat);
	const lonN = parseFloat(lon);
	const latValid = Number.isFinite(latN) && latN >= -90 && latN <= 90;
	const lonValid = Number.isFinite(lonN) && lonN >= -180 && lonN <= 180;
	const valid = latValid && lonValid;

	const dirtied = invalidate;

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!valid || saving) return;
		await save(async () => {
			await saveWeatherConfig({
				latitude: latN,
				longitude: lonN,
				unit,
				pollSeconds: Math.max(5, poll) * 60
			});
			await weatherReconnect();
		});
	};

	const find = async (event: FormEvent) => {
		event.preventDefault();
		if (!query.trim() || finding) return;
		setFinding(true);
		setFindError('');
		setPlaces(null);
		try {
			setPlaces(await findPlaces(query));
		} catch (error) {
			setFindError(String(error));
		} finally {
			setFinding(false);
		}
	};
	const pick = (place: Place) => {
		setQuery(`${place.name}, ${place.area}`);
		setLat(String(place.latitude));
		setLon(String(place.longitude));
		setPlaces(null);
		dirtied();
	};

	return (
		<>
			<ConnectionStatus raw={statusText} />
			<form onSubmit={find}>
				<Field label="Place">
					<span className="st-with-action">
						<Input
							aria-label="Place"
							placeholder="City or postcode"
							value={query}
							onChange={(e) => setQuery(e.currentTarget.value)}
						/>
						<Action
							type="submit"
							aria-label={finding ? 'Finding…' : 'Find'}
							disabled={!query.trim() || finding}
						>
							{finding ? 'Finding…' : 'Find'}
						</Action>
					</span>
				</Field>
			</form>
			{places?.map((place) => (
				<Item
					key={`${place.latitude},${place.longitude}`}
					name={place.name}
					meta={place.area}
					onClick={() => pick(place)}
				/>
			))}
			{places?.length === 0 && <Note>No place found. Try another spelling.</Note>}
			{findError && <Note tone="error">Could not look it up: {findError}</Note>}
			<Field label="Latitude">
				<Input
					inputMode="decimal"
					placeholder="51.5072"
					value={lat}
					aria-invalid={lat !== '' && !latValid}
					onChange={(e) => {
						setLat(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			{lat !== '' && !latValid && (
				<Note tone="error">Latitude is a number between −90 and 90.</Note>
			)}
			<Field label="Longitude">
				<Input
					inputMode="decimal"
					placeholder="-0.1276"
					value={lon}
					aria-invalid={lon !== '' && !lonValid}
					onChange={(e) => {
						setLon(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>
			{lon !== '' && !lonValid && (
				<Note tone="error">Longitude is a number between −180 and 180.</Note>
			)}
			<Field label="Units">
				<Select
					value={unit}
					options={UNITS}
					aria-label="Units"
					onChange={(v) => {
						setUnit(v);
						dirtied();
					}}
				/>
			</Field>
			<Field label="Refresh, minutes">
				<Input
					type="number"
					min={5}
					max={360}
					value={poll}
					onChange={(e) => {
						setPoll(Number(e.currentTarget.value));
						dirtied();
					}}
				/>
			</Field>
			<Actions>
				<SaveAction saving={saving} disabled={!valid || saving} onClick={onSave} />
			</Actions>
			<Feedback saved={saved} error={saveError} />
		</>
	);
}
