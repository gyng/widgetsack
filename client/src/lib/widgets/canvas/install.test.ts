import { beforeEach, expect, it } from 'vitest';
import { firstWidgets, noteInstall, usedEarlier } from './install';

beforeEach(() => localStorage.clear());

it('a new install starts with the starter widgets, also once its own stores are there', () => {
	noteInstall();
	localStorage.setItem('_mediaStore', '{}');
	noteInstall();
	expect(usedEarlier()).toBe(false);
	expect(firstWidgets().map((l) => l.id)).not.toContain('earlier-button');
});

it('an update keeps showing the widgets there were', () => {
	localStorage.setItem('_mediaStore', '{}');
	noteInstall();
	expect(usedEarlier()).toBe(true);
	expect(firstWidgets().map((l) => l.id)).toContain('earlier-button');
});
