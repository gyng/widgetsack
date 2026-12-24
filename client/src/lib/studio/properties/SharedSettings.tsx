import { useState } from 'react';
import type { WidgetDef } from '../../core/layoutTree';
import CssEditor from '../../widgets/CssEditor';
import { Action, Actions, Field, Input, InsetInput, Note, Pair } from '../kit';
import { typedNumber, type OnOp } from './fields';
import Part from './Part';

export type Usage = {
	label: string;
	locations: { key: string; count: number }[];
	onRefresh?: () => void;
};

/** Everything here changes the library widget, and so every copy that is linked to it. */
export default function SharedSettings({
	groupId,
	def,
	usage,
	onOp
}: {
	groupId: string;
	def: WidgetDef;
	usage: Usage;
	onOp: OnOp;
}) {
	const [key, setKey] = useState('');
	const [target, setTarget] = useState('');
	const defId = def.id;
	const addParam = () => {
		if (!key) return;
		onOp({ op: 'addDefParam', defId, key, target: target || undefined });
		setKey('');
		setTarget('');
	};
	return (
		<Part title="Linked copies">
			<Note>{usage.label}</Note>
			{usage.locations.length > 0 && (
				<ul className="st-note">
					{usage.locations.map((place) => (
						<li key={place.key}>
							{place.key}: {place.count}
						</li>
					))}
				</ul>
			)}
			<Actions>
				<Action tone="quiet" onClick={() => onOp({ op: 'makeIndependentCopy', id: groupId })}>
					Make independent copy
				</Action>
				{usage.onRefresh && (
					<Action tone="quiet" onClick={usage.onRefresh}>
						Refresh usage
					</Action>
				)}
			</Actions>
			<Field label="Shared name">
				<Input
					value={def.name}
					onInput={(e) => onOp({ op: 'renameDef', defId, name: e.currentTarget.value })}
				/>
			</Field>
			<div role="group" aria-label="Shared size">
				<Pair>
					<InsetInput
						label="w"
						type="number"
						value={def.size.w}
						onInput={(e) => {
							const w = typedNumber(e.currentTarget, 1);
							if (w !== null) onOp({ op: 'setDefSize', defId, w, h: def.size.h });
						}}
					/>
					<InsetInput
						label="h"
						type="number"
						value={def.size.h}
						onInput={(e) => {
							const h = typedNumber(e.currentTarget, 1);
							if (h !== null) onOp({ op: 'setDefSize', defId, w: def.size.w, h });
						}}
					/>
				</Pair>
			</div>
			<Field label="Shared CSS" stack>
				<CssEditor
					value={def.css ?? ''}
					onBlur={(css) => onOp({ op: 'setDefCss', defId, css })}
					placeholder="color: red;  .value …"
					ariaLabel="custom widget css"
				/>
			</Field>
			<Field label="New setting" help="A setting that each copy can change.">
				<Input
					aria-label="Parameter key"
					placeholder="Name"
					value={key}
					onChange={(e) => setKey(e.currentTarget.value)}
				/>
			</Field>
			<Field label="Changes">
				<Input
					aria-label="Parameter target path"
					placeholder="unit.sensor"
					value={target}
					onChange={(e) => setTarget(e.currentTarget.value)}
				/>
			</Field>
			<Action tone="quiet" onClick={addParam}>
				Add setting
			</Action>
		</Part>
	);
}
