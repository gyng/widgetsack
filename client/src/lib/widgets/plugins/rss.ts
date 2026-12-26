// The RSS plugin: a server-side feed poller (widgetsack/src/rss.rs), a settings panel (feed URL +
// count), and a self-sourcing RSS widget. Calling `registerRssPlugin()` (via plugins/index.ts)
// registers the source + the settings panel + the `rss` widget type.

import { registerPlugin } from '../plugin';
import { settingsPane } from '../settingsPane';
import { rssSource } from './rss-source';
import Rss from '../meters/Rss';
import { asMeter } from '../registry';

export const registerRssPlugin = (): void =>
	registerPlugin({
		id: 'rss',
		name: 'RSS',
		description: 'Headlines from any public RSS or Atom feed.',
		sources: [rssSource],
		setup: 'Choose feeds',
		settings: settingsPane(() => import('./RssSettings')),
		statusSensor: 'rss.status',
		widgets: [
			{
				meta: {
					// Self-sourcing (binds:'none'): reads the rss.list JSON sensor from the hub (which
					// demand-gates the backend poll), like the Connections widget.
					type: 'rss',
					category: 'Weather and news',
					binds: 'none',
					interactive: true, // a headline opens its page
					label: 'RSS',
					description: 'Headlines from the feeds you follow. Click one to read it.',
					defaultSize: { w: 260, h: 150 },
					defaultConfig: { title: '', maxRows: 8 },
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
							label: 'headlines',
							kind: 'number',
							min: 1,
							max: 30,
							step: 1,
							group: 'Data',
							help: 'how many headlines to show'
						},
						{
							key: 'color',
							label: 'accent',
							kind: 'color',
							group: 'Appearance',
							help: 'header / bullet color (blank = theme accent)'
						}
					]
				},
				component: asMeter(Rss)
			}
		]
	});
