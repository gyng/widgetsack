import Icon from '../Icon';
// Interactive HA meter (molecule): a media_player — album art + now-playing text + transport (prev /
// play-pause / next) + a volume slider with mute. Reads title/artist/state/volume from the entity
// JSON (binds: 'json'); controls emit onControl (media_player.media_play_pause / media_next_track /
// media_previous_track / volume_set / volume_mute) which stage/control.ts turns into ha_call_service. volume
// service_data is built by the pure core/haControls helper. Prop-only (AGENTS.md §6) — the `art` URL
// is resolved by the sibling HaMediaPlayerHost (entity_picture → ha_media_art → art-scheme URL).
import { mediaVolumeSet } from '../../core/haControls';
import type { ControlEvent } from '../meterProps';
import { haTileState, stateWords } from '../../core/haTileState';
import HaSlider from './HaSlider';
import HaTileNotice from './HaTileNotice';
import './HaControls.css';

type HaState = { state?: string; attributes?: Record<string, unknown> };

type Props = {
	value?: unknown;
	/** The `ha.status` sample (host-supplied): undefined = not wired, null = no status heard yet. */
	haStatus?: string | null;
	label?: string;
	onControl?: (e: ControlEvent) => void;
	showTransport?: boolean;
	showVolume?: boolean;
	art?: string; // resolved cover URL (art-scheme), supplied by the host
};

export default function HaMediaPlayer({
	value = null,
	haStatus,
	label,
	onControl,
	showTransport = true,
	showVolume = true,
	art
}: Props) {
	const s = (value ?? null) as HaState | null;
	const state = s?.state ?? '—';
	const attrs = (s?.attributes ?? {}) as Record<string, unknown>;
	const name = label ?? (attrs.friendly_name as string | undefined) ?? 'Media';
	const title = attrs.media_title as string | undefined;
	const artist =
		(attrs.media_artist as string | undefined) ??
		(attrs.media_series_title as string | undefined) ??
		(attrs.app_name as string | undefined);
	const playing = state === 'playing';
	const active = state !== 'off' && state !== 'unavailable' && state !== 'standby';
	const vol = attrs.volume_level as number | undefined; // 0..1
	const muted = attrs.is_volume_muted === true;

	const call = (service: string, data?: Record<string, unknown>): void =>
		onControl?.({ domain: 'media_player', service, ...(data ? { data } : {}) });
	const setVol = (pct: number): void => {
		const c = mediaVolumeSet(pct);
		call(c.service, c.data);
	};

	// No live data (plugin unset / offline / entity unavailable / still waiting) → the shared notice.
	const tile = haTileState(haStatus, value);
	if (tile.kind !== 'ok')
		return <HaTileNotice className="ha-media np-ha-media" label={name} tile={tile} />;

	return (
		<div className="ha-media np-ha-media" data-part="root">
			{art ? <img className="art" data-part="art" src={art} alt="" /> : null}
			<div className="np-ha-media-body">
				<span className="label" data-part="label">
					{name}
				</span>
				<span className="now" data-part="value">
					{title ?? stateWords(active ? state : 'idle')}
					{artist ? ` · ${artist}` : ''}
				</span>
				{showTransport && active && (
					<div className="ha-media-tx" data-part="controls">
						<button
							type="button"
							aria-label={`Previous on ${name}`}
							onClick={() => call('media_previous_track')}
						>
							<Icon name="previous" />
						</button>
						<button
							type="button"
							aria-label={playing ? `Pause ${name}` : `Play ${name}`}
							onClick={() => call('media_play_pause')}
						>
							<Icon name={playing ? 'pause' : 'play'} />
						</button>
						<button
							type="button"
							aria-label={`Next on ${name}`}
							onClick={() => call('media_next_track')}
						>
							<Icon name="next" />
						</button>
					</div>
				)}
				{showVolume && vol != null && (
					<div className="ha-media-vol" data-part="volume">
						<button
							type="button"
							className={muted ? 'on' : ''}
							aria-label={`${muted ? 'Unmute' : 'Mute'} ${name}`}
							aria-pressed={muted}
							onClick={() => call('volume_mute', { is_volume_muted: !muted })}
						>
							<Icon name={muted ? 'mute' : 'speaker-high'} />
						</button>
						<HaSlider
							min={0}
							max={100}
							value={Math.round(vol * 100)}
							aria-label={`${name} volume`}
							onCommit={setVol}
						/>
					</div>
				)}
			</div>
		</div>
	);
}
