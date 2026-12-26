// Inspector control for a `kind:'macro'` config field: edit an ordered list of {domain, service,
// data?} action calls run in sequence on press. Controlled (value + onChange) and prop-only — the
// immutable edit ops live in core/macro.ts; this just wires them to row inputs. `domain`/`service`
// are plain text with native <datalist> autocomplete of common values; an entity picker (also a
// datalist, fed the HA catalog) writes `data.entity_id` for the common case, while `data` stays an
// editable JSON escape hatch for everything else (committed on blur so partial JSON never clobbers
// the field).
import { useState } from 'react';
import {
	addAction,
	moveAction,
	OPEN,
	openedBy,
	removeAction,
	updateAction,
	withEntityId,
	type Macro,
	type MacroAction
} from '../core/macro';
import Select from './Select';
import { Action, Actions, Input, Note, Pair } from '../studio/kit';

type Props = {
	value: Macro;
	onChange: (next: Macro) => void;
	// HA entity ids (e.g. "light.kitchen") for the entity-picker datalist; empty/absent → free text.
	entities?: string[];
};

// Autocomplete suggestions — the inputs stay free text, these are just hints. Covers the HA control
// family + the built-in `media` (now-playing) domain.
const DOMAIN_SUGGESTIONS = [
	'light',
	'switch',
	'fan',
	'cover',
	'lock',
	'climate',
	'media_player',
	'scene',
	'script',
	'automation',
	'input_boolean',
	'input_number',
	'input_select',
	'input_button',
	'vacuum',
	'media'
];
const SERVICE_SUGGESTIONS = [
	'toggle',
	'turn_on',
	'turn_off',
	'trigger',
	'press',
	'select_option',
	'set_value',
	'set_temperature',
	'set_hvac_mode',
	'set_fan_mode',
	'set_percentage',
	'open_cover',
	'close_cover',
	'stop_cover',
	'set_cover_position',
	'lock',
	'unlock',
	'volume_set',
	'volume_mute',
	'media_play_pause',
	'media_next_track',
	'media_previous_track',
	'playpause',
	'next',
	'previous'
];

const MEDIA = [
	{ value: 'playpause', label: 'Play or pause' },
	{ value: 'next', label: 'Next track' },
	{ value: 'previous', label: 'Previous track' }
];

const dataToText = (data: Record<string, unknown> | undefined): string =>
	data ? JSON.stringify(data) : '';

export default function MacroEditor({ value, onChange, entities = [] }: Props) {
	const actions = value ?? [];
	const add = (action?: MacroAction) => onChange(addAction(actions, action));
	return (
		<div>
			{/* Shared datalists referenced by every row's inputs (one per document; only one MacroEditor
			    renders at a time — for the selected widget). */}
			<datalist id="macro-domains">
				{DOMAIN_SUGGESTIONS.map((d) => (
					<option key={d} value={d} />
				))}
			</datalist>
			<datalist id="macro-services">
				{SERVICE_SUGGESTIONS.map((s) => (
					<option key={s} value={s} />
				))}
			</datalist>
			<datalist id="macro-entities">
				{entities.map((e) => (
					<option key={e} value={e} />
				))}
			</datalist>

			{actions.length === 0 ? (
				<Note>No actions yet. The button does nothing until you add one.</Note>
			) : null}
			{actions.map((a, i) => (
				<MacroRow
					key={i}
					action={a}
					first={i === 0}
					last={i === actions.length - 1}
					onPatch={(patch) => onChange(updateAction(actions, i, patch))}
					onUp={() => onChange(moveAction(actions, i, -1))}
					onDown={() => onChange(moveAction(actions, i, 1))}
					onRemove={() => onChange(removeAction(actions, i))}
				/>
			))}
			<Actions>
				<Action onClick={() => add({ domain: OPEN, service: 'target' })}>Open something</Action>
				<Action onClick={() => add({ domain: 'media', service: 'playpause' })}>
					Control media
				</Action>
				<Action onClick={() => add()}>Home Assistant</Action>
			</Actions>
		</div>
	);
}

const entityOf = (action: MacroAction): string =>
	(action.data?.entity_id as string | undefined) ?? '';

function MacroRow({
	action,
	first,
	last,
	onPatch,
	onUp,
	onDown,
	onRemove
}: {
	action: MacroAction;
	first: boolean;
	last: boolean;
	onPatch: (patch: Partial<MacroAction>) => void;
	onUp: () => void;
	onDown: () => void;
	onRemove: () => void;
}) {
	const [dataText, setDataText] = useState(dataToText(action.data));
	const [dataError, setDataError] = useState(false);
	// Local buffer so typing an entity doesn't re-write `data` (and remount the row) on every keystroke;
	// committed on blur, like the JSON field.
	const [entityText, setEntityText] = useState(entityOf(action));
	// Data changed by the other field, a reorder or undo replaces what is typed here.
	const [seed, setSeed] = useState(dataText);
	if (dataToText(action.data) !== seed) {
		setSeed(dataToText(action.data));
		setDataText(dataToText(action.data));
		setEntityText(entityOf(action));
		setDataError(false);
	}

	// Commit the data field: empty clears `data`; a JSON object sets it; anything else flags an error
	// and leaves the committed value untouched (the text stays so the user can fix it).
	const commitData = () => {
		const t = dataText.trim();
		if (t === seed) return setDataError(false);
		if (t === '') {
			setDataError(false);
			onPatch({ data: undefined });
			return;
		}
		try {
			const parsed = JSON.parse(t) as unknown;
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
				setDataError(true);
				return;
			}
			setDataError(false);
			onPatch({ data: parsed as Record<string, unknown> });
		} catch {
			setDataError(true);
		}
	};

	const commitEntity = () => {
		if (entityText !== entityOf(action)) onPatch({ data: withEntityId(action.data, entityText) });
	};

	const simple =
		action.domain === OPEN && action.service === 'target' ? (
			<Input
				placeholder="App, folder, file or web address"
				aria-label="Open"
				value={openedBy(action)}
				onChange={(e) => onPatch({ data: { target: e.currentTarget.value } })}
			/>
		) : action.domain === 'media' && MEDIA.some((m) => m.value === action.service) ? (
			<Select
				aria-label="Media"
				value={action.service}
				options={MEDIA}
				onChange={(service) => onPatch({ service })}
			/>
		) : null;

	return (
		<div className="st-macro">
			{simple ?? (
				<>
					<Pair>
						<Input
							placeholder="domain"
							aria-label="Domain"
							list="macro-domains"
							title="For example light, switch, scene, script or media"
							value={action.domain}
							onChange={(e) => onPatch({ domain: e.currentTarget.value })}
						/>
						<Input
							placeholder="service"
							aria-label="Service"
							list="macro-services"
							title="For example toggle or turn_on. For media: playpause, next, previous"
							value={action.service}
							onChange={(e) => onPatch({ service: e.currentTarget.value })}
						/>
					</Pair>
					<Input
						placeholder="Entity, e.g. light.kitchen"
						aria-label="Entity"
						list="macro-entities"
						title="Optional Home Assistant entity"
						value={entityText}
						onChange={(e) => setEntityText(e.currentTarget.value)}
						onBlur={commitEntity}
					/>
					<Input
						code
						placeholder='{"brightness_pct":60}'
						aria-label="Extra data (JSON)"
						aria-invalid={dataError}
						title="Optional JSON, added to the entity above"
						value={dataText}
						onChange={(e) => setDataText(e.currentTarget.value)}
						onBlur={commitData}
					/>
				</>
			)}
			<Actions>
				<Action tone="quiet" title="Move up" disabled={first} onClick={onUp}>
					Up
				</Action>
				<Action tone="quiet" title="Move down" disabled={last} onClick={onDown}>
					Down
				</Action>
				<Action tone="quiet" aria-label="Remove action" onClick={onRemove}>
					Remove
				</Action>
			</Actions>
		</div>
	);
}
