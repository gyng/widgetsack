import Icon from '../Icon';
// Interactive HA meter (molecule): a lock toggle. Reads locked/unlocked from the entity JSON
// (binds: 'json'); a tap emits onControl (lock.lock / lock.unlock) which stage/control.ts turns into
// ha_call_service. Prop-only (AGENTS.md §6).
import type { ControlEvent } from '../meterProps';
import { haTileState, stateWords } from '../../core/haTileState';
import HaTileNotice from './HaTileNotice';
import './HaControls.css';

type HaState = { state?: string; attributes?: Record<string, unknown> };

type Props = {
	value?: unknown;
	/** The `ha.status` sample (host-supplied): undefined = not wired, null = no status heard yet. */
	haStatus?: string | null;
	label?: string;
	onControl?: (e: ControlEvent) => void;
};

export default function HaLock({ value = null, haStatus, label, onControl }: Props) {
	const s = (value ?? null) as HaState | null;
	const state = s?.state ?? '—';
	const locked = state === 'locked';
	const name = label ?? (s?.attributes?.friendly_name as string | undefined) ?? 'Lock';

	// No live data (plugin unset / offline / entity unavailable / still waiting) → the shared notice.
	const tile = haTileState(haStatus, value);
	if (tile.kind !== 'ok')
		return <HaTileNotice className="ha-lock np-ha-lock" label={name} tile={tile} />;

	return (
		<button
			type="button"
			className={`ha-lock np-ha-lock${locked ? ' locked' : ''}`}
			data-part="root"
			aria-pressed={locked}
			onClick={() => onControl?.({ domain: 'lock', service: locked ? 'unlock' : 'lock' })}
		>
			<span className="icon" data-part="icon" aria-hidden="true">
				<Icon name={locked ? 'lock' : 'unlock'} />
			</span>
			<span className="label" data-part="label">
				{name}
			</span>
			<span className="state" data-part="state">
				{stateWords(state)}
			</span>
		</button>
	);
}
