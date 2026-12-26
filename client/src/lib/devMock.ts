// DEV-ONLY Tauri shim. Lets the SPA boot in a PLAIN browser (`npm run dev`, no Tauri runtime) so the
// layout + interactions can be driven/screenshotted by Playwright. It is installed ONLY in dev when
// there is no real Tauri context (the actual WebView always has `window.__TAURI_INTERNALS__`), and is
// stripped from production builds (`cargo tauri build` sets `import.meta.env.DEV` false → dead-code
// eliminated). It takes the STUDIO role unless told otherwise and answers the boot commands with empty/canned data; the
// goal is a clean-booting editor to exercise, not real telemetry.
import { markWelcomed } from './widgets/canvas/firstRun';
import { ASLEEP, KEEP_AWAKE_ITEM } from './core/awake';
import type { LayoutRule } from './core/layoutRules';
import type { TrayWidget } from './core/trayItems';
import { DEFAULT_APP_PREFS } from './core/updateNotice';
import { DEFAULT_MENU_BAR_LOOK, type MenuBarConfig } from './core/menuBar';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { ChatMessage } from './core/llm';
import { emit } from '@tauri-apps/api/event';
import { COMMANDS, EVENTS } from './bridge/contract';

const MONITOR = {
	name: 'Mock-1920',
	size: { width: 1920, height: 1080 },
	position: { x: 0, y: 0 },
	// workArea is required by @tauri-apps/api's mapMonitor (it reads workArea.position/.size); omitting
	// it makes primaryMonitor()/currentMonitor() throw "reading 'position'" → an 'overlay init failed' warn.
	workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1032 } },
	scaleFactor: 1
};

// The backend's own defaults, kept for as long as the page is open.
const MENU_BAR: MenuBarConfig = {
	enabled: true,
	items: [
		{ sensor: 'cpu.total', label: 'CPU' },
		{ sensor: 'mem.used', label: 'MEM' }
	],
	widgets: [
		{ type: 'readings', height: 94, config: {} },
		{ type: 'volume', height: 40, config: {} },
		{ type: 'keepawake', height: 40, config: {} }
	],
	look: DEFAULT_MENU_BAR_LOOK
};
let menuBar = MENU_BAR;
let awake = ASLEEP;
let trayWidgets: TrayWidget[] = [];
let layoutRules: LayoutRule[] = [];
let trayItems = [
	{ id: KEEP_AWAKE_ITEM, label: 'Keep awake', icon: true, shown: true },
	{ id: 'button:1', label: 'Movie night', icon: false, shown: true }
];

type MockOptions = {
	layout?: string;
	/** What is playing, by session. */
	sessions?: Promise<Record<number, unknown>>;
	monitorName?: string;
	monitorSize?: { width: number; height: number };
};

const mockReplies = new Set<string>();
/** Streams a long, formatted answer. A question with "fail" in it breaks off half way. */
async function mockReply(requestId: string, question: string): Promise<void> {
	const send = (token: string, done: boolean, error?: string) =>
		emit(EVENTS.llmDelta, { requestId, token, done, error });
	const line = 'A widget shows **one thing** at a glance, such as `cpu.total`.\n\n';
	const reply =
		`You asked: *${question}*\n\n- first point\n- second point\n\n` +
		'```\nwidgetsack --studio\n```\n' +
		line.repeat(12);
	mockReplies.add(requestId);
	const words = reply.split(/(?<= )/);
	const end = question.includes('fail') ? 20 : words.length;
	await new Promise((done) => setTimeout(done, 400));
	for (const word of words.slice(0, end)) {
		await new Promise((done) => setTimeout(done, 25));
		if (!mockReplies.has(requestId)) return;
		await send(word, false);
	}
	mockReplies.delete(requestId);
	await send('', true, end < words.length ? 'The connection was lost' : undefined);
}

export function installDevMock(opts: MockOptions = {}): void {
	// The label picks the app (App.tsx): Studio, or with `?mockWindow=main` an overlay and with
	// `?mockWindow=menubar` the menu bar panel.
	const label = new URLSearchParams(window.location.search).get('mockWindow') ?? 'studio';
	mockWindows(label);
	if (opts.monitorName) MONITOR.name = opts.monitorName;
	if (opts.monitorSize) MONITOR.size = opts.monitorSize;
	// Every other visit is by someone who has used the app: `?mockNewInstall` shows the welcome.
	if (!new URLSearchParams(window.location.search).has('mockNewInstall')) markWelcomed();

	let evtId = 0;
	let overlayEdit = false; // backend-owned overlay edit state
	const handleCommand: Parameters<typeof mockIPC>[0] = (cmd, args) => {
		switch (cmd) {
			case COMMANDS.registerCustomHtml:
				return null; // browser preview uses the isolated srcdoc fallback
			case COMMANDS.releaseCustomHtml:
				return undefined;
			case COMMANDS.readAiUsage:
				return {
					version: 1,
					metrics: [
						{
							id: 'weekly',
							label: 'Weekly',
							kind: 'quota',
							unit: '%',
							period: 'week',
							scope: 'demo account',
							used: 42,
							limit: 100,
							resetsAt: Date.now() + 86400000
						},
						{
							id: 'tokens',
							label: 'Tokens',
							kind: 'tokens',
							unit: 'tokens',
							period: 'today',
							scope: 'demo activity',
							used: 1250000
						}
					],
					bankedResets: { available: 2 },
					note: 'Browser demo data; native app reads live provider usage.'
				};
			case COMMANDS.mcpStatus:
			case COMMANDS.mcpSetPreferences:
				return {
					enabled: !!(args as Record<string, unknown>)?.enabled,
					browserAccess: !!(args as Record<string, unknown>)?.browserAccess,
					yolo: !!(args as Record<string, unknown>)?.yolo,
					running: !!(args as Record<string, unknown>)?.enabled,
					endpoint: (args as Record<string, unknown>)?.enabled
						? 'http://127.0.0.1:12345/mcp'
						: null,
					browserUrl: null,
					config: {
						mcpServers: { widgetsack: { command: 'C:/mock/widgetsack.exe', args: ['--mcp'] } }
					}
				};
			case COMMANDS.coveredOverlays:
				return [];
			case COMMANDS.shownLayouts:
				return {};
			case COMMANDS.layoutRules:
				return layoutRules;
			case COMMANDS.setLayoutRules:
				layoutRules = (args as { rules: LayoutRule[] }).rules;
				return [];
			case COMMANDS.listTrayItems:
				return trayItems;
			case COMMANDS.showTrayItem: {
				const { id, shown } = args as { id: string; shown: boolean };
				return (trayItems = trayItems.map((item) => (item.id === id ? { ...item, shown } : item)));
			}
			case COMMANDS.menubarConfig:
				return menuBar;
			case COMMANDS.menubarSave:
				menuBar = ((args as Record<string, unknown>).config ?? MENU_BAR) as typeof MENU_BAR;
				return menuBar;
			case COMMANDS.mcpStudioClaim:
				return true;
			case COMMANDS.mcpStudioReply:
				return undefined;
			case COMMANDS.listMonitorInputs:
				return [
					{
						gdi: 'mock-display',
						stable: 'mock-primary',
						friendly: 'Mock primary display',
						primary: true,
						current_input: 15,
						supported: [15, 17, 18],
						width: 1920,
						height: 1080,
						refresh_hz: 60
					}
				];
			case COMMANDS.getAudioMixer:
				return {
					sessions: [{ id: 'mock-session', name: 'Music app', level: 0.5, muted: false }],
					microphone: { level: 1, muted: false }
				};
			case COMMANDS.setAudioSession:
			case COMMANDS.setMicrophoneMute:
				return undefined;
			case COMMANDS.checkServiceHealth:
				return { status: 200, latencyMs: 25, certificateDays: 60, error: null };
			// --- boot: persistence / themes / controls / fonts (empty so the studio opens blank,
			// unless the caller supplies a canned layout — the screenshot rig does) ---
			case COMMANDS.loadLayout:
				// A Playwright spec can hand the studio a canned (or deliberately corrupt) widgets.json
				// through `?mockLayout=<json>` — e.g. to boot an empty monitor or the unparseable-file path.
				return opts.layout ?? new URLSearchParams(window.location.search).get('mockLayout');
			case COMMANDS.backupLayout:
				// The unparseable-layout path: the backend copies widgets.json aside and returns the path.
				return 'C:/mock/config/widgets.json.bad-1700000000000';
			case COMMANDS.listLayouts:
			case COMMANDS.listWindowLabels:
			case COMMANDS.subsystemTimings:
				return [];
			case COMMANDS.processDiagnostics:
				// Shape mirrors diag.ts ProcessDiag (the Diagnostics tab's host-process row).
				return { pid: 4242, cpuPercent: 0, memBytes: 0, virtualBytes: 0, uptimeSecs: 0, cpus: 1 };
			case COMMANDS.exportLayout:
				return `C:/mock/Downloads/${(args as { name: string }).name}.layout.json`;
			case COMMANDS.revealSacksDir:
				return undefined;
			case COMMANDS.loadControls:
			case COMMANDS.loadTheme:
			case COMMANDS.readSack:
			case COMMANDS.readPluginPackageAsset:
			case COMMANDS.watchDesktopPicture:
				return null;
			case COMMANDS.desktopPicture: {
				// `?wallpaper=1`: a color of its own for every monitor.
				if (!new URLSearchParams(window.location.search).get('wallpaper')) return null;
				const [x] = (args as { at: [number, number] | null }).at ?? [0];
				const fill = `hsl(${200 + x / 10} 40% 35%)`;
				return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="${fill}"/></svg>`)}`;
			}
			case COMMANDS.installPluginPackage:
			case COMMANDS.checkPluginPackageUpdate:
			case COMMANDS.packageFetch:
				// No network in the mock — throw so the panel surfaces an honest failure (mirrors
				// llmSynthesize) instead of pretending an install/check/fetch succeeded.
				throw new Error('no network in dev mock');
			case COMMANDS.removePluginPackage:
			case COMMANDS.logClient:
				return undefined;
			case COMMANDS.systemFonts:
				// Windows' own variable font, so the weight and width options have something to offer.
				return [
					{
						name: 'Bahnschrift',
						fontName: 'Bahnschrift',
						path: 'C:\\Windows\\Fonts\\bahnschrift.ttf',
						weight: 400,
						style: 'normal',
						stretch: 100,
						weights: [300, 700],
						widths: [75, 100],
						perUser: false
					}
				];
			case COMMANDS.mainHasWork:
				return false;
			case COMMANDS.listThemes:
			case COMMANDS.listSacks:
			case COMMANDS.listPluginPackages:
			case COMMANDS.listWallpapers:
			case COMMANDS.getLogs:
			case COMMANDS.mainReclaimed:
			case COMMANDS.windowStateHints:
			case COMMANDS.listDisplayNames:
				// 'list_display_names' (Windows-only friendly monitor names) has no real displays under the
				// mock, so the switcher falls back to the device tag — and the boot stays self-policing.
				return [];
			case COMMANDS.currentWorkArea:
				return { x: 0, y: 0, w: MONITOR.size.width, h: MONITOR.size.height - 48 };

			// --- system readings ---
			case COMMANDS.setActiveSensors:
				// Only seed the vector display when it is on the stage. No background mock timer.
				if ((args as { ids: string[] }).ids.includes('proc.list')) {
					const ts_ms = Date.now();
					const scalar = (sensor: string, value: number) => ({
						sensor,
						ts_ms,
						value: { kind: 'scalar', value }
					});
					void emit(EVENTS.telemetry, [
						scalar('cpu.total', 46),
						scalar('gpu.util', 57),
						scalar('mem.used.bytes', 10_480_000_000),
						scalar('mem.total', 17_179_869_184),
						scalar('net.down', 2_600_000),
						scalar('net.up', 480_000),
						...[24, 61, 42, 74, 55, 32, 19, 61].map((v, i) => scalar('cpu.core.' + i, v)),
						{
							sensor: 'proc.list',
							ts_ms,
							value: {
								kind: 'json',
								value: [
									{ name: 'chrome.exe', pct: 18, bytes: 900_000_000 },
									{ name: 'code.exe', pct: 6, bytes: 520_000_000 },
									{ name: 'system', pct: 1.5, bytes: 240_000_000 }
								]
							}
						}
					]);
				}
				return undefined;
			case COMMANDS.getSystemSensorCatalog:
				return ['cpu.core.0.freq', 'disk.c.total', 'disk.c.free', 'disk.c.read', 'disk.c.write'];
			// --- media (now-playing): no sessions / no caps ---
			case COMMANDS.getInitialSessions:
				return (opts.sessions ?? Promise.resolve({})).then((sessions) => ({ sessions }));
			case COMMANDS.mediaCapabilities:
				return null;

			// --- window / monitor plugin: one fake 1920×1080 monitor (empty list → no multi-monitor UI) ---
			case 'plugin:window|available_monitors':
				// `?monitors=2` adds a second one, to the right; 3, a laptop below as well.
				return [
					MONITOR,
					{ ...MONITOR, name: 'Mock-side', position: { x: 1920, y: 0 } },
					{
						...MONITOR,
						name: 'Mock-laptop',
						scaleFactor: 2,
						position: { x: 200, y: 1080 },
						size: { ...MONITOR.size, width: 2560, height: 1600 }
					}
				].slice(0, Number(new URLSearchParams(window.location.search).get('monitors')) || 1);
			case 'plugin:window|current_monitor':
			case 'plugin:window|primary_monitor':
				return MONITOR;
			case 'plugin:window|inner_position':
			case 'plugin:window|outer_position':
				return MONITOR.position;
			case 'plugin:window|inner_size':
			case 'plugin:window|outer_size':
				return MONITOR.size;
			case 'plugin:window|scale_factor':
				return MONITOR.scaleFactor;
			case 'plugin:window|get_all_windows':
				return [label];
			case 'plugin:webview|get_all_webviews':
				return [{ label, windowLabel: label }];

			// --- overlay edit mode (Ctrl+E in the studio flips the shared overlay state) ---
			case COMMANDS.toggleOverlayEdit:
				overlayEdit = !overlayEdit;
				void emit(EVENTS.toggleEdit, overlayEdit);
				return overlayEdit;
			case COMMANDS.getOverlayEdit:
				return overlayEdit;

			// --- event plugin: listen returns a handle id; everything else resolves ---
			case 'plugin:event|listen':
				return ++evtId;

			// --- autostart (launch at login) ---
			case COMMANDS.autostartGet:
			case COMMANDS.autostartSet:
				return false;

			case 'plugin:app|version':
				return '0.0.0';
			// --- dev / multi instance badge: the e2e mock is a normal (non-dev, non-multi) instance ---
			case COMMANDS.isDevInstance:
				return false;

			// --- app update check: pretend we're current; no background result yet; opening a URL and
			// revealing the log dir are no-ops; the log path is a fixed fake. ---
			case COMMANDS.checkAppUpdate:
				return {
					current: '0.0.0',
					latest: '0.0.0',
					url: 'https://github.com/gyng/widgetsack/releases',
					update_available: false
				};
			case COMMANDS.getAppUpdate: {
				const latest = new URLSearchParams(window.location.search).get('mockUpdate');
				const url = `https://github.com/gyng/widgetsack/releases/tag/v${latest}`;
				return latest && { current: '0.0.0', latest, url, update_available: true };
			}
			case COMMANDS.setTrayWords:
				return undefined;
			case COMMANDS.setStreamDeck:
				return (args as { on: boolean }).on;
			case COMMANDS.installStreamDeckPlugin:
				return null;
			case COMMANDS.getAppPrefs:
			case COMMANDS.setUpdateCheck:
				return { ...DEFAULT_APP_PREFS, tray_widgets: trayWidgets };
			case COMMANDS.claudeNeedsKeychain:
				return true;
			case COMMANDS.setTrayWidgets:
				trayWidgets = (args as { widgets: TrayWidget[] }).widgets;
				return null;
			case COMMANDS.getEditHotkey:
				return { hotkey: 'Ctrl+Alt+E', active: true, error: null };
			case COMMANDS.setEditHotkey: {
				const hotkey = String((args as { hotkey?: unknown } | undefined)?.hotkey ?? 'Off');
				return { hotkey, active: hotkey !== 'Off', error: null };
			}
			case COMMANDS.openUrl:
			case COMMANDS.revealLogDir:
				return undefined;
			case COMMANDS.logFilePath:
				return 'C:/mock/logs/widgetsack.log';

			// --- Home Assistant proxy: not configured, no entities. Catalogs MUST be [] (not null) —
			// ha-source caches the result and later .map()s it; a null would throw on the next read. ---
			case COMMANDS.haConnect:
			case COMMANDS.haDisconnect:
				return undefined;
			case COMMANDS.listHaEntities:
				// A few canned entities so the dev studio's sensor typeahead has something to filter/pick
				// (there's no live telemetry under the mock). Shape mirrors HaEntity (ha-types.ts).
				return [
					{ entity_id: 'sensor.cpu_load', state: '12', friendly_name: 'CPU Load', unit: '%' },
					{
						entity_id: 'sensor.cpu_temp',
						state: '54',
						friendly_name: 'CPU Temperature',
						unit: '°C'
					},
					{ entity_id: 'sensor.memory_used', state: '41', friendly_name: 'Memory Used', unit: '%' },
					{ entity_id: 'light.kitchen', state: 'on', friendly_name: 'Kitchen Light' }
				];
			case COMMANDS.haConfigStatus:
				return { configured: false, url: null, insecure: false, base_path: '' };
			case COMMANDS.haRegistrySnapshot:
				return { areas: [], devices: [], entities: [] };
			case COMMANDS.haTestConnection:
				return { ha_version: null };

			// --- MQTT proxy: not configured, empty catalog (same []-not-null rule as HA). ---
			case COMMANDS.mqttConnect:
			case COMMANDS.mqttDisconnect:
				return undefined;
			case COMMANDS.mqttCatalog:
				return [];
			case COMMANDS.mqttConfigStatus:
				return {
					configured: false,
					host: '',
					port: 1883,
					username: '',
					client_id: '',
					topics: [],
					tls: false,
					insecure: false,
					discovery: false
				};

			// --- audio outputs (the Spectrum widget's device picker + the Audio Switcher) ---
			case COMMANDS.listAudioOutputs:
				return [
					{ id: 'dev-speakers', name: 'Speakers (Realtek)' },
					{ id: 'dev-headphones', name: 'Headphones (USB)' },
					{ id: 'dev-hdmi', name: 'HDMI Display' }
				];
			case COMMANDS.defaultAudioOutput:
				return 'dev-speakers';
			case COMMANDS.setDefaultAudioOutput:
				return undefined;
			case COMMANDS.getAudioVolume:
				return { level: 0.5, muted: false };
			case COMMANDS.keepAwakeStatus:
				return awake;
			case COMMANDS.setKeepAwake: {
				const { on, minutes, screen } = args as { on: boolean; minutes: number; screen: boolean };
				awake = {
					active: on,
					screen: on && screen,
					until_ms: on && minutes ? Date.now() + minutes * 60_000 : null
				};
				void emit(EVENTS.awakeChanged, awake);
				return awake;
			}
			case COMMANDS.setTrayItems:
				return undefined;
			case COMMANDS.setAudioVolume:
			case COMMANDS.setAudioMute:
				return undefined;

			// --- stocks proxy: not configured (mirrors HA/MQTT; shape = StocksStatus). ---
			case COMMANDS.stocksConnect:
			case COMMANDS.stocksDisconnect:
				return undefined;
			case COMMANDS.stocksConfigStatus:
				return { configured: false, provider: '', symbols: [], pollSeconds: 60 };

			// --- weather proxy: the source connects at boot; just ack (no location → it idles). ---
			case COMMANDS.weatherConnect:
			case COMMANDS.weatherDisconnect:
				return undefined;
			case COMMANDS.weatherFindPlaces:
				return [
					{ name: 'Berlin', area: 'State of Berlin, Germany', latitude: 52.52, longitude: 13.41 },
					{
						name: 'Berlin',
						area: 'New Hampshire, United States',
						latitude: 44.47,
						longitude: -71.19
					}
				];
			case COMMANDS.weatherConfigStatus:
				return { configured: false, latitude: 0, longitude: 0, unit: 'celsius', pollSeconds: 900 };

			// --- RSS proxy: the source connects at boot; just ack (no feed → it idles). ---
			case COMMANDS.rssConnect:
			case COMMANDS.rssDisconnect:
				return undefined;
			case COMMANDS.rssConfigStatus:
				return { configured: false, url: '', count: 8, title: '', pollSeconds: 900 };

			// --- Agenda / ICS proxy: the source connects at boot; just ack (no feed → it idles). ---
			case COMMANDS.agendaConnect:
			case COMMANDS.agendaDisconnect:
				return undefined;
			case COMMANDS.agendaConfigStatus:
				return { configured: false, hosts: [], title: '', pollSeconds: 1800 };

			// --- AI provider: not configured (shape = LlmStatus). `llm_complete` returns canned layout
			// ops so the layout assistant is exercisable under Playwright without a real model. ---
			case COMMANDS.llmConfigStatus:
				return {
					configured: false,
					active: 'openai',
					providers: {},
					temperature: 0.7,
					maxTokens: 1024,
					agentControl: false
				};
			case COMMANDS.setAgentControl:
			case COMMANDS.controlStart:
			case COMMANDS.controlStop:
			case COMMANDS.llmClearKey:
				return undefined;
			case COMMANDS.llmTestConnection:
				return { model: 'mock', reply: 'OK' };
			case COMMANDS.llmListModels:
				return [];
			case COMMANDS.llmComplete:
				return '{"ops":[{"op":"addWidget","widgetType":"clock"}],"summary":"added a clock (mock)"}';
			case COMMANDS.llmStream: {
				const { requestId, messages } = args as { requestId: string; messages: ChatMessage[] };
				void mockReply(requestId, messages.at(-1)!.content);
				return undefined;
			}
			case COMMANDS.llmCancel:
				mockReplies.delete((args as { requestId: string }).requestId);
				return undefined;
			case COMMANDS.llmTranscribe:
				return 'add a clock to the top left'; // canned transcript so the mic flow is testable in dev
			case COMMANDS.llmSynthesize:
				// No provider TTS in dev — reject so speakSmart falls back to the browser voice.
				throw new Error('no provider TTS in dev mock');

			// --- wallpapers (Background section) ---
			case COMMANDS.wallpaperPath:
				return `C:/mock/wallpapers/${(args as { name?: string } | undefined)?.name ?? ''}`;
			case COMMANDS.installedApps:
				return ['Calculator', 'File Explorer', 'Notepad', 'Spotify', 'Steam'].map((name) => ({
					name,
					target: `shell:AppsFolder\\${name}`
				}));
			case COMMANDS.monitorBrightness:
				return 70;
			case COMMANDS.setMonitorBrightness:
			case COMMANDS.songLyrics:
			case COMMANDS.appIcon:
				return null;
			case COMMANDS.takeSetup:
				return new URLSearchParams(window.location.search).get('mockSetup');
			case COMMANDS.openTarget:
			case COMMANDS.openWallpapersDir:
				return null;

			// --- widget actuation (only fired by clicking a live control, never at boot) ---
			case COMMANDS.runWidgetCommand:
				return { stdout: 'Mock command output', stderr: '', exitCode: 0, truncated: false };
			case COMMANDS.mediaControl:
			case COMMANDS.haCallService:
				return null;

			default:
				// Plugin no-ops (event unlisten, window setters), saves, devtools, set_* → resolve void.
				// HA/MQTT + anything unhandled → null (only called when those panels are opened). Log it so
				// a genuinely missing boot command is visible in the console during a Playwright run.
				if (
					cmd.startsWith('plugin:') ||
					cmd.startsWith('save_') ||
					cmd.startsWith('set_') ||
					cmd === COMMANDS.openDevtools ||
					cmd === COMMANDS.writeSack
				) {
					return undefined;
				}
				console.warn('[devMock] unhandled command', cmd, args);
				return null;
		}
	};
	mockIPC(handleCommand, { shouldMockEvents: true });
}
