import type { ReactNode } from 'react';
import type { AlignH, AlignV, Group, Length, WidgetDef } from '../../core/layoutTree';
import GroupChartOptions from '../../widgets/GroupChartOptions';
import Select from '../../widgets/Select';
import { Action, Actions, Field, Input, Note } from '../kit';
import AppearanceFields, { overrideCount } from './AppearanceFields';
import CodeSection, { type Code } from './CodeSection';
import { LeafAlignFields, LeafBoxFields, RectFields, SizeFields, type OnOp } from './fields';
import Part from './Part';
import SharedSettings, { type Usage } from './SharedSettings';
import { sentence } from './text';

export default function GroupProperties({
	group,
	saved,
	def,
	defs,
	dirty,
	placement,
	basis,
	halign,
	valign,
	usage,
	code,
	arrange,
	onEditDefinition,
	onOp
}: {
	group: Group;
	saved: Group | null;
	/** The library widget this group is a linked copy of. */
	def: WidgetDef | null;
	defs: WidgetDef[];
	dirty: Set<string>;
	placement: 'flow' | 'floating' | null;
	basis?: Length;
	halign?: AlignH;
	valign?: AlignV;
	usage: Usage;
	code: Code;
	arrange: ReactNode;
	onEditDefinition?: (id: string) => void;
	onOp: OnOp;
}) {
	const { id } = group;
	const patch = (change: Partial<Group>) => onOp({ op: 'patchGroup', id, patch: change });
	const setParam = (key: string, value: string) =>
		patch({ params: { ...group.params, [key]: value } });
	// A free group keeps its place, and its own size if it has one, in `config`.
	const size = def?.size ?? group.size;
	const rectValue = (key: 'x' | 'y' | 'w' | 'h'): number => {
		const own = group.config?.[key];
		return typeof own === 'number' ? own : key === 'w' || key === 'h' ? size[key] : 0;
	};

	return (
		<>
			{def?.params?.map((param) => {
				const name = param.label ?? param.key;
				return (
					<Field key={param.key} label={sentence(name)} dirty={dirty.has('param.' + param.key)}>
						{param.choices ? (
							// Unset means the default, which is what the widget shows.
							<Select
								value={`${group.params?.[param.key] ?? param.default ?? ''}`}
								options={param.choices}
								onChange={(value) => setParam(param.key, value)}
								aria-label={`param ${name}`}
							/>
						) : (
							<Input
								aria-label={name}
								title={param.target}
								value={`${group.params?.[param.key] ?? ''}`}
								onInput={(e) => setParam(param.key, e.currentTarget.value)}
							/>
						)}
					</Field>
				);
			})}
			{def?.params?.some((param) => param.imported) && (
				<Note>Shared widget parameters keep embedded pages sandboxed.</Note>
			)}
			{!def?.params?.some((param) => param.key === 'smooth') && (
				<GroupChartOptions
					group={group}
					library={{ version: 1, defs }}
					// `def` and `params` are named even when undefined, so the copy is unlinked.
					onChange={(next) => patch({ ...next, def: next.def, params: next.params })}
				/>
			)}
			{placement && (
				<Part title="Position" startOpen>
					{placement === 'floating' ? (
						<RectFields
							free
							value={rectValue}
							onChange={(key, value) => patch({ config: { ...group.config, [key]: value } })}
						/>
					) : (
						<>
							<SizeFields
								label="size in parent"
								basis={basis}
								// "Fit" is 'content', not unset: the group then fits its content instead of
								// being cut off at an old stored size.
								onMode={(mode) =>
									onOp({
										op: 'setBasis',
										id,
										basis: mode === 'grow' ? { fr: 1 } : mode === 'fixed' ? 100 : 'content'
									})
								}
								onLength={(length) => onOp({ op: 'setBasis', id, basis: length })}
							/>
							<LeafAlignFields id={id} halign={halign} valign={valign} onOp={onOp} />
						</>
					)}
				</Part>
			)}
			<Part title="Appearance" meta={overrideCount(group)}>
				{placement === 'flow' && <LeafBoxFields id={id} node={code.node} onOp={onOp} />}
				<AppearanceFields
					unit={group}
					saved={saved}
					cssDirty={dirty.has('css')}
					cssLabel="group css"
					onCss={(css) => patch({ css })}
					onOp={onOp}
				/>
			</Part>
			{def && <SharedSettings groupId={id} def={def} usage={usage} onOp={onOp} />}
			<CodeSection code={code} />
			<Actions>
				{def ? (
					<Action
						tone="quiet"
						onClick={() =>
							onEditDefinition ? onEditDefinition(def.id) : onOp({ op: 'editDef', defId: def.id })
						}
					>
						Edit shared widget
					</Action>
				) : (
					<Action tone="quiet" onClick={() => onOp({ op: 'makeWidget', id })}>
						Save to My widgets
					</Action>
				)}
				{arrange}
				<Action
					tone="quiet"
					title="Split into separate widgets"
					onClick={() => onOp({ op: 'ungroup', id })}
				>
					Ungroup
				</Action>
				<Action tone="danger" onClick={() => onOp({ op: 'remove', id })}>
					Remove
				</Action>
			</Actions>
		</>
	);
}
