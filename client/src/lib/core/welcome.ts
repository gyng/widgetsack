// The sets a new user can start from. Each replaces the monitor's widgets, so trying another one is
// just another pick.
import { DASHBOARD_SACKS } from './dashboardSacks';
import { desktopMonitorLayout } from './desktopPack';
import { emptyRoot, type MonitorLayout } from './layoutTree';
import { stackWidgets, starterMonitor } from './starterPack';

export type WelcomeSet = {
	id: string;
	name: string;
	about: string;
	make: (mac: boolean) => MonitorLayout;
};

const dashboard = (name: string) => (): MonitorLayout => ({
	root: emptyRoot(),
	floating: stackWidgets(DASHBOARD_SACKS[`Built-in: ${name}`].library!.defs)
});

/** A new layout starts in grid mode; the stage fits the set into its cells. */
export const makeSet = (set: WelcomeSet, mac: boolean): MonitorLayout => ({
	...set.make(mac),
	mode: 'grid'
});

export const WELCOME_SETS: readonly WelcomeSet[] = [
	{
		id: 'starter',
		name: 'Starter',
		about: 'clock, network speed, music and system load.',
		make: starterMonitor
	},
	{
		id: 'desktop',
		name: 'Desktop',
		about: 'a large date, detailed system readings and AI quotas.',
		make: desktopMonitorLayout
	},
	{
		id: 'work',
		name: 'Work',
		about: 'agenda, focus timer and tasks. Add your calendar in Plugins.',
		make: dashboard('Work')
	},
	{
		id: 'gaming',
		name: 'Gaming',
		about: 'GPU, performance history, ping and music.',
		make: dashboard('Gaming')
	},
	{
		id: 'home',
		name: 'Home',
		about: 'weather, agenda and household tasks. Set up weather and calendar in Plugins.',
		make: dashboard('Home')
	},
	{
		id: 'minimal',
		name: 'Minimal',
		about: 'time, download speed and CPU.',
		make: dashboard('Minimal')
	},
	{
		id: 'empty',
		name: 'Empty',
		about: 'nothing yet. Add widgets one at a time.',
		make: () => ({ root: emptyRoot(), floating: [] })
	}
];
