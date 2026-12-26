// Finds a place by name, for the weather. The lookup only happens when asked for.
import { useState, type FormEvent } from 'react';
import { errorText } from '../../core/errorText';
import { Action, Field, Input, Item, Note } from '../../studio/kit';
import { findPlaces, type Place } from './weather-commands';

export default function PlaceSearch({
	chosen = '',
	onPick
}: {
	/** The name of the place in use. */
	chosen?: string;
	onPick: (place: Place) => void;
}) {
	const [query, setQuery] = useState(chosen);
	const [places, setPlaces] = useState<Place[] | null>(null);
	const [finding, setFinding] = useState(false);
	const [error, setError] = useState('');

	const find = async (event: FormEvent) => {
		event.preventDefault();
		if (!query.trim() || finding) return;
		setFinding(true);
		setError('');
		setPlaces(null);
		try {
			setPlaces(await findPlaces(query));
		} catch (error) {
			setError(errorText(error));
		} finally {
			setFinding(false);
		}
	};
	const pick = (place: Place) => {
		setQuery(`${place.name}, ${place.area}`);
		setPlaces(null);
		onPick(place);
	};

	return (
		<>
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
			{error && <Note tone="error">Could not look it up: {error}</Note>}
		</>
	);
}
