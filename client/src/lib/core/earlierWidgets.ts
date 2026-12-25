// What the primary monitor showed in versions up to 0.0.74 until a layout was saved. Someone who never
// saved one still sees these after an update, instead of the widgets a new install starts with.
import { group, leaf, type Leaf } from './layoutTree';
import { EARLIER_NETWORK, freshIds, getTemplate, instantiateTemplate } from './templates';
import { createWidget } from './widget';

const place = (id: string, x: number, y: number, template = getTemplate(id)!): Leaf => {
	return leaf(
		group(`earlier-${id}`, { ...template.size }, freshIds(instantiateTemplate(template)), {
			name: template.name,
			config: { x, y }
		})
	);
};

export const earlierWidgets = (): Leaf[] => [
	place('system', 16, 16),
	place('network', 16, 176, EARLIER_NETWORK),
	place('nowplaying', 210, 16),
	leaf({
		...createWidget('button', 'earlier-button'),
		rect: { x: 16, y: 310, w: 90, h: 44 },
		config: { label: 'tap' },
		interactive: true
	})
];
