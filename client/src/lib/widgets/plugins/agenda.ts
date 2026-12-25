// The Agenda plugin: a server-side ICS poller (widgetsack/src/agenda.rs), a settings panel (feed URL),
// and a self-sourcing Agenda widget. Calling `registerAgendaPlugin()` (via plugins/index.ts) registers
// the source + the settings panel + the `agenda` widget type.

import { registerPlugin } from '../plugin';
import { settingsPane } from '../settingsPane';
import { agendaSource } from './agenda-source';
import Agenda from '../meters/Agenda';
import { asMeter } from '../registry';

export const registerAgendaPlugin = (): void =>
	registerPlugin({
		id: 'agenda',
		name: 'Agenda',
		description:
			'Upcoming events from a calendar feed (ICS), such as the private address of a Google calendar.',
		sources: [agendaSource],
		setup: 'Add calendar',
		settings: settingsPane(() => import('./AgendaSettings')),
		statusSensor: 'agenda.status',
		widgets: [
			{
				meta: {
					// Self-sourcing (binds:'none'): reads the agenda.list JSON sensor from the hub (which
					// demand-gates the backend poll), like the Connections / RSS widgets.
					type: 'agenda',
					category: 'Time and tasks',
					binds: 'none',
					interactive: true,
					label: 'Agenda',
					description: 'Show upcoming events from the configured ICS calendar feed.',
					defaultSize: { w: 280, h: 260 },
					defaultConfig: { title: '', maxRows: 6 },
					configFields: [
						{
							key: 'title',
							label: 'header',
							kind: 'text',
							group: 'Data',
							help: 'optional title above the list'
						},
						{
							key: 'maxRows',
							label: 'events',
							kind: 'number',
							min: 1,
							max: 20,
							step: 1,
							group: 'Data',
							help: 'how many upcoming events to show'
						},
						{
							key: 'color',
							label: 'accent',
							kind: 'color',
							group: 'Appearance',
							help: 'time / timeline color (blank = theme accent)'
						}
					]
				},
				component: asMeter(Agenda)
			}
		]
	});
