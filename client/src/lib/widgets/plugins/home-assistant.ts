// The Home Assistant plugin (Phase 8c) — the first build-time plugin, and the worked
// example of the Phase 8 plugin API. Calling `registerHomeAssistantPlugin()` registers its
// source + widgets via `registerPlugin`; plugins/index.ts calls it (error-isolated) for
// Canvas. Adding HA touches no core wiring: the widgets go through the same
// registerMeta/createWidget path as the built-ins, and the data rides the existing
// `telemetry` event (see ha-source.ts).

import { registerPlugin } from '../plugin';
import { settingsPane } from '../settingsPane';
import { haSource } from './ha-source';
import { haCallService } from './ha-commands';
import HaSensor from '../meters/HaSensor';
import HaLight from '../meters/HaLight';
import HaClimate from '../meters/HaClimate';
import HaSwitch from '../meters/HaSwitch';
import HaScene from '../meters/HaScene';
import HaFan from '../meters/HaFan';
import HaCover from '../meters/HaCover';
import HaLock from '../meters/HaLock';
import HaBinarySensor from '../meters/HaBinarySensor';
import HaInput from '../meters/HaInput';
import HaMediaPlayerHost from './HaMediaPlayerHost';
import { asMeter } from '../registry';

// HA widgets have no defaultSensor — the entity is unknown until the user picks one from
// the inspector's sensor dropdown (which lists `ha.<entity_id>` ids once connected). They
// bind 'json' so the meter receives the whole HA state object (state + attributes).
export const registerHomeAssistantPlugin = (): void =>
	registerPlugin({
		id: 'home-assistant',
		name: 'Home Assistant',
		description: 'Show sensors and control lights, climate and other Home Assistant devices.',
		sources: [haSource],
		setup: 'Connect Home Assistant',
		settings: settingsPane(() => import('./HaSettings')),
		statusSensor: 'ha.status',
		// The catch-all control handler: any non-media {domain, service} bang is an HA service call
		// (light.turn_on, climate.set_temperature, …), targeting the action's explicit `data.entity_id`
		// (macros on an unbound button supply it) or, falling back, the firing widget's bound
		// `ha.<entity>` sensor. Resolves to a no-op when there's no entity to target; rejects on
		// invoke failure so a macro run can record the failed step.
		actions: [
			{
				domain: '*',
				dispatch: async ({ domain, service, data }, { sensor }) => {
					const entity_id =
						(data?.entity_id as string | undefined) ??
						(sensor && sensor.startsWith('ha.') ? sensor.slice('ha.'.length) : undefined);
					if (!entity_id) return;
					// Merge the action's control data (e.g. brightness, temperature) with the resolved entity.
					await haCallService(domain, service, { entity_id, ...data });
				}
			}
		],
		// All grouped under a "Home Assistant" palette category. Read-only meters (sensor /
		// binary_sensor) omit `interactive`; the control widgets set it so clicks aren't passed through
		// the overlay. Every control just emits onControl — the `'*'` action above performs the
		// ha_call_service, resolving the entity from the bound `ha.<entity>` sensor. The control
		// widgets expose `show*` toggles so each sub-control (mode / fan / brightness / position …) can
		// be turned off per widget.
		widgets: [
			{
				meta: {
					type: 'ha.sensor',
					binds: 'json',
					label: 'HA Sensor',
					description:
						'A Home Assistant sensor, such as temperature, humidity or power, with its unit.',
					category: 'Home Assistant',
					defaultSize: { w: 150, h: 44 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaSensor)
			},
			{
				meta: {
					type: 'ha.binary_sensor',
					binds: 'json',
					label: 'HA Binary Sensor',
					description: 'A Home Assistant on/off sensor, such as a door, window or motion sensor.',
					category: 'Home Assistant',
					defaultSize: { w: 150, h: 44 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaBinarySensor)
			},
			{
				meta: {
					type: 'ha.light',
					binds: 'json',
					label: 'HA Light',
					description: 'Turn a Home Assistant light on or off and set its brightness.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 120, h: 56 },
					defaultConfig: { showBrightness: true },
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						},
						{
							key: 'showBrightness',
							label: 'brightness slider',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show a brightness slider under the on/off toggle'
						}
					]
				},
				component: asMeter(HaLight)
			},
			{
				meta: {
					type: 'ha.switch',
					binds: 'json',
					label: 'HA Switch',
					description: 'Turn a Home Assistant switch or smart plug on or off.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 120, h: 48 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaSwitch)
			},
			{
				meta: {
					type: 'ha.fan',
					binds: 'json',
					label: 'HA Fan',
					description: 'Control a Home Assistant fan: on, off and speed.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 150, h: 56 },
					defaultConfig: { showSpeed: true, showOscillate: true },
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						},
						{
							key: 'showSpeed',
							label: 'speed slider',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show a fan-speed slider'
						},
						{
							key: 'showOscillate',
							label: 'oscillate toggle',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show an oscillation on/off control'
						}
					]
				},
				component: asMeter(HaFan)
			},
			{
				meta: {
					type: 'ha.climate',
					binds: 'json',
					label: 'HA Climate / A-C',
					description: 'A Home Assistant thermostat: target temperature, mode and fan.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 170, h: 92 },
					defaultConfig: { showMode: true, showTemp: true, showFan: true },
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						},
						{
							key: 'showMode',
							label: 'mode toggle',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show the HVAC mode control (heat / cool / off …)'
						},
						{
							key: 'showTemp',
							label: 'temp buttons',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show the target-temperature − / + buttons'
						},
						{
							key: 'showFan',
							label: 'fan-mode select',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show the fan-mode picker'
						}
					]
				},
				component: asMeter(HaClimate)
			},
			{
				meta: {
					type: 'ha.cover',
					binds: 'json',
					label: 'HA Cover',
					description: 'Open, close or position Home Assistant blinds, curtains or a garage door.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 150, h: 76 },
					defaultConfig: { showButtons: true, showPosition: true },
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						},
						{
							key: 'showButtons',
							label: 'open / close buttons',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show open / stop / close buttons'
						},
						{
							key: 'showPosition',
							label: 'position slider',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show a 0–100 % position slider'
						}
					]
				},
				component: asMeter(HaCover)
			},
			{
				meta: {
					type: 'ha.lock',
					binds: 'json',
					label: 'HA Lock',
					description: 'Lock or unlock a Home Assistant lock.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 120, h: 48 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaLock)
			},
			{
				meta: {
					type: 'ha.scene',
					binds: 'json',
					label: 'HA Scene',
					description: 'Start a Home Assistant scene or script.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 130, h: 40 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaScene)
			},
			{
				meta: {
					type: 'ha.input',
					binds: 'json',
					label: 'HA Input',
					description: 'Change a Home Assistant helper: a toggle, number or choice.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 160, h: 48 },
					defaultConfig: {},
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						}
					]
				},
				component: asMeter(HaInput)
			},
			{
				meta: {
					type: 'ha.media_player',
					binds: 'json',
					label: 'HA Media Player',
					description: 'Control a Home Assistant media player: play, pause, skip and volume.',
					category: 'Home Assistant',
					interactive: true,
					defaultSize: { w: 240, h: 120 },
					defaultConfig: { showTransport: true, showVolume: true },
					configFields: [
						{
							key: 'label',
							label: 'label',
							kind: 'text',
							group: 'Data',
							help: 'caption (blank = the entity’s friendly name)'
						},
						{
							key: 'showTransport',
							label: 'transport buttons',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show previous / play-pause / next buttons'
						},
						{
							key: 'showVolume',
							label: 'volume slider',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'show a volume slider'
						}
					]
				},
				component: asMeter(HaMediaPlayerHost)
			}
		]
	});
