// The MQTT plugin — a generic broker source registered as a peer to Home Assistant. Calling
// `registerMqttPlugin()` (via plugins/index.ts) registers the source + the settings panel. MQTT
// values bind to the built-in Text / Gauge / Bar / Sparkline meters via their `mqtt.<topic>`
// sensor ids, so the plugin contributes no widgets of its own.

import { registerPlugin } from '../plugin';
import { mqttSource } from './mqtt-source';
import MqttSettings from './MqttSettings';

export const registerMqttPlugin = (): void =>
	registerPlugin({
		id: 'mqtt',
		name: 'MQTT',
		description:
			'Turns MQTT topics into sensors named mqtt.<topic>. Works with zigbee2mqtt, Tasmota, ESPHome and your own devices. It can also find devices announced for Home Assistant.',
		sources: [mqttSource],
		settings: MqttSettings,
		statusSensor: 'mqtt.status'
	});
