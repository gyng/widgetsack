// The place one weather widget shows, instead of the location set for all of them. It is written as
// "51.51,-0.13 London": the position decides, the name is for people.

export type WeatherPlace = { latitude: number; longitude: number; name: string };

export function parsePlace(text: unknown): WeatherPlace | null {
	const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s+(.*?))?\s*$/.exec(
		typeof text === 'string' ? text : ''
	);
	if (!match) return null;
	const [latitude, longitude] = [Number(match[1]), Number(match[2])];
	if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
	return { latitude, longitude, name: match[3] ?? '' };
}

export const placeText = ({ latitude, longitude, name }: WeatherPlace): string =>
	`${latitude.toFixed(2)},${longitude.toFixed(2)} ${name}`.trim();

const hasPlace = (text: unknown): boolean => typeof text === 'string' && text.trim() !== '';

/** The part of a sensor id that says which place it is for. Mirrors `place_of` in weather.rs. */
const placeKey = (place: WeatherPlace | null): string =>
	place ? `${Math.round(place.latitude * 100)}_${Math.round(place.longitude * 100)}` : 'unknown';

/** `weather.*` ids for the place in a widget's settings; unchanged when it has none. */
export function weatherIds(
	ids: Record<string, string>,
	config?: Record<string, unknown>
): Record<string, string> {
	if (!hasPlace(config?.place)) return ids;
	const at = `weather.at.${placeKey(parsePlace(config?.place))}.`;
	return Object.fromEntries(
		Object.entries(ids).map(([name, id]) => [name, id.replace(/^weather\./, at)])
	);
}

/** What to do when a weather widget has nothing to show, and the plugin where that is done. Its own
 * place is in the widget's settings. */
export const weatherSetup = (place: unknown): { setup: string; plugin?: string } =>
	hasPlace(place) && !parsePlace(place)
		? { setup: 'Choose the place again in the settings.' }
		: { setup: 'Set your location', plugin: 'weather' };
