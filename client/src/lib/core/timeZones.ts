// Clocks for other places. No React/Tauri — unit-tested.
import { t } from './i18n';

const zones = (): string[] => Intl.supportedValuesOf('timeZone');
const plain = (text: string): string =>
	text
		.trim()
		.toLowerCase()
		.replace(/[\s_]+/g, ' ');

/** Names people use for places that the time zone list calls something else. */
const PLACES: Record<string, string> = {
	utc: 'UTC',
	gmt: 'UTC',
	'san francisco': 'America/Los_Angeles',
	seattle: 'America/Los_Angeles',
	california: 'America/Los_Angeles',
	boston: 'America/New_York',
	miami: 'America/New_York',
	washington: 'America/New_York',
	austin: 'America/Chicago',
	dallas: 'America/Chicago',
	houston: 'America/Chicago',
	beijing: 'Asia/Shanghai',
	shenzhen: 'Asia/Shanghai',
	mumbai: 'Asia/Kolkata',
	delhi: 'Asia/Kolkata',
	'new delhi': 'Asia/Kolkata',
	bangalore: 'Asia/Kolkata',
	hanoi: 'Asia/Ho_Chi_Minh',
	osaka: 'Asia/Tokyo',
	canberra: 'Australia/Sydney',
	geneva: 'Europe/Zurich',
	barcelona: 'Europe/Madrid',
	munich: 'Europe/Berlin',
	frankfurt: 'Europe/Berlin',
	edinburgh: 'Europe/London'
};

const valid = (zone: string): boolean => {
	try {
		new Intl.DateTimeFormat('en', { timeZone: zone });
		return true;
	} catch {
		return false;
	}
};

const resolved = new Map<string, string | null>();

/** The time zone of a city ("Tokyo", "New York") or of a zone's own name ("Asia/Tokyo"); null when
 * there is none by that name. */
export function resolveZone(place: string): string | null {
	const name = plain(place);
	if (!name) return null;
	let zone = resolved.get(name);
	if (zone === undefined) {
		zone =
			PLACES[name] ??
			zones().find((z) => plain(z.slice(z.lastIndexOf('/') + 1)) === name) ??
			(name.includes('/') && valid(place.trim()) ? place.trim() : null);
		resolved.set(name, zone);
	}
	return zone;
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** How far `zone` is ahead of UTC at `ms`, in milliseconds. */
export function zoneOffset(ms: number, zone: string): number {
	let format = formats.get(zone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-US', {
			timeZone: zone,
			hourCycle: 'h23',
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			hour: 'numeric',
			minute: 'numeric',
			second: 'numeric'
		});
		formats.set(zone, format);
	}
	const part = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
	const wall = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
	return wall - Math.floor(ms / 1000) * 1000;
}

/** A date whose UTC fields read as the wall clock in `zone`, or on this computer without one. */
export function wallClock(date: Date, zone?: string | null): Date {
	const ms = date.getTime();
	return new Date(ms + (zone ? zoneOffset(ms, zone) : date.getTimezoneOffset() * -60_000));
}

export type WorldTime = { name: string; zone: string | null; day: string; ahead: string };

/** What to say beside each place's time: another day than here, and how many hours ahead. */
export function worldTimes(places: string, now: Date): WorldTime[] {
	const names = cityList(places);
	const here = wallClock(now);
	const dayOf = (d: Date): number => Math.floor(d.getTime() / 86_400_000);
	return names.map((place) => {
		const zone = resolveZone(place);
		const name = place.slice(place.lastIndexOf('/') + 1).replace(/_/g, ' ');
		if (!zone) return { name, zone, day: '', ahead: '' };
		const there = wallClock(now, zone);
		const days = dayOf(there) - dayOf(here);
		const hours = Math.round((there.getTime() - here.getTime()) / 900_000) / 4;
		return {
			name,
			zone,
			day: days > 0 ? t('Tomorrow') : days < 0 ? t('Yesterday') : '',
			ahead: hours === 0 ? 'Same time' : `${hours > 0 ? '+' : '−'}${Math.abs(hours)} h`
		};
	});
}

/** The places in a list a person typed. */
export const cityList = (places: string): string[] =>
	places
		.split(/[,;\n]/)
		.map((place) => place.trim())
		.filter(Boolean);
