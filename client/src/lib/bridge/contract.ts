// The Rust↔TS bridge contract: every Tauri event name and invoke command name as a single
// constant, so the two sides can't silently drift. MUST mirror widgetsack/src/bridge.rs —
// when a wire string changes, update both files in the same change (AGENTS.md §5/§8).
// Pure data (no imports, no Tauri): safe to import from any ring.

/** Tauri event names (Rust `emit` → TS `listen`, plus a few client↔client broadcasts). */
export const EVENTS = {
	// telemetry / streaming (sensors.rs + ha/mqtt/stocks; llm.rs; log.rs)
	telemetry: 'telemetry',
	mcpStudioRequest: 'mcp_studio_request',
	llmDelta: 'llm_delta',
	llmConfigChanged: 'llm_config_changed',
	log: 'log',
	// media session deltas (state.rs::updater kinds → event.rs::emit_to_bridge)
	sessionCreate: 'session_create',
	sessionUpdate: 'session_update',
	sessionDelete: 'session_delete',
	// config-file watchers (command/)
	layoutChanged: 'layout_changed',
	themesChanged: 'themes_changed',
	controlsChanged: 'controls_changed',
	// tray / global-hotkey / single-instance broadcasts (main.rs). toggle_edit carries the NEW
	// backend-owned overlay edit state (boolean) — from the hotkey or toggle_overlay_edit (Ctrl+E)
	toggleEdit: 'toggle_edit',
	arrangeZones: 'arrange_zones',
	// tray Quit: flush pending writes, then ack with quit_flushed (command/windows.rs; bridge/appQuit.ts)
	appQuitting: 'app_quitting',
	// re-fit overlays to the current display layout (tray "Re-fit overlays" + auto on display change)
	refitOverlays: 'refit_overlays',
	// a window was set passive again (set_window_interactive(false)); payload = its label → re-send rects
	resyncInteractiveRects: 'resync_interactive_rects',
	// the desktop picture behind a subscribed window changed (desktop_picture.rs; no payload)
	desktopPictureChanged: 'desktop_picture_changed',
	// keep awake was turned on or off, or ran out (awake.rs)
	awakeChanged: 'awake_changed',
	// a widget's own item in the tray menu was clicked (tray_items.rs); payload = its id
	trayItem: 'tray_item',
	trayChanged: 'tray_changed',
	trayWidgets: 'tray_widgets',
	menubarSensors: 'menubar_sensors',
	// a full-screen app came in front of an overlay, or left (fullscreen.rs); payload = covered labels
	coveredChanged: 'covered_changed',
	layoutSwitched: 'layout_switched',
	// foreign-window drag watcher (windowmgr.rs)
	winDragStart: 'win_drag_start',
	winDragEnd: 'win_drag_end',
	// background app-update check result (update.rs → lib/appUpdate.ts)
	appUpdate: 'app_update',
	// client↔client only (never emitted by Rust; centralized for the same one-source reason)
	overlayLayerStatus: 'overlay_layer_status',
	pluginSetup: 'plugin_setup',
	diagRequest: 'diag:request',
	diagReport: 'diag:report'
} as const;

/** Tauri invoke command names (TS `invoke` → the `#[tauri::command]` fns registered in
 * widgetsack/src/main.rs `invoke_handler`; a command's wire name IS its Rust fn name). */
export const COMMANDS = {
	menubarConfig: 'menubar_config',
	menubarSave: 'menubar_save',
	openPluginSetup: 'open_plugin_setup',
	takePluginSetup: 'take_plugin_setup',
	menubarOpenStudio: 'menubar_open_studio',
	menubarLocalSensors: 'menubar_local_sensors',
	menubarReadings: 'menubar_readings',
	claudeNeedsKeychain: 'claude_needs_keychain',
	setClaudeKeychain: 'set_claude_keychain',
	// the tray's own texts (tray_words.rs)
	setTrayWords: 'set_tray_words',
	// the Stream Deck plugin (streamdeck.rs)
	setStreamDeck: 'set_stream_deck',
	installStreamDeckPlugin: 'install_stream_deck_plugin',
	mcpStatus: 'mcp_status',
	mcpSetPreferences: 'mcp_set_preferences',
	mcpStudioClaim: 'mcp_studio_claim',
	mcpStudioReply: 'mcp_studio_reply',
	// the shared WebView2 args every window must be created with (mcp.rs browser_args)
	webviewBrowserArgs: 'webview_browser_args',
	getAudioMixer: 'get_audio_mixer',
	setAudioSession: 'set_audio_session',
	setMicrophoneMute: 'set_microphone_mute',
	checkServiceHealth: 'check_service_health',
	runWidgetCommand: 'run_widget_command',
	registerCustomHtml: 'register_custom_html',
	releaseCustomHtml: 'release_custom_html',
	readAiUsage: 'read_ai_usage',
	// media / now-playing (command/sessions.rs, media.rs)
	getInitialSessions: 'get_initial_sessions',
	// dev/extra-instance flag (main.rs) — drives the studio's "dev" badge
	isDevInstance: 'is_dev_instance',
	mediaControl: 'media_control',
	mediaCapabilities: 'media_capabilities',
	// layout persistence + saved layout profiles (command/)
	loadLayout: 'load_layout',
	saveLayout: 'save_layout',
	backupLayout: 'backup_layout',
	windowStateHints: 'window_state_hints',
	// main → keepalive: why `main` is destroying itself (empty everywhere vs. secondaries populated)
	mainReclaimed: 'main_reclaimed',
	mainHasWork: 'main_has_work',
	listLayouts: 'list_layouts',
	readLayout: 'read_layout',
	saveLayoutAs: 'save_layout_as',
	deleteLayout: 'delete_layout',
	// control remaps (command/)
	loadControls: 'load_controls',
	saveControls: 'save_controls',
	// themes (command/)
	listThemes: 'list_themes',
	loadTheme: 'load_theme',
	saveTheme: 'save_theme',
	deleteTheme: 'delete_theme',
	// wallpapers (command/)
	listWallpapers: 'list_wallpapers',
	wallpaperPath: 'wallpaper_path',
	openTarget: 'open_target',
	installedApps: 'installed_apps',
	songLyrics: 'song_lyrics',
	appIcon: 'app_icon',
	openWallpapersDir: 'open_wallpapers_dir',
	// sacks (command/)
	listSacks: 'list_sacks',
	readSack: 'read_sack',
	writeSack: 'write_sack',
	// third-party plugin packages (command/)
	listPluginPackages: 'list_plugin_packages',
	readPluginPackageAsset: 'read_plugin_package_asset',
	installPluginPackage: 'install_plugin_package',
	checkPluginPackageUpdate: 'check_plugin_package_update',
	removePluginPackage: 'remove_plugin_package',
	packageFetch: 'package_fetch',
	setPackageEnabled: 'set_package_enabled',
	// foreign windows / monitors / click-through (windowmgr.rs, clickthrough.rs, display.rs)
	listWindows: 'list_windows',
	snapWindow: 'snap_window',
	pointerProbe: 'pointer_probe',
	coveredOverlays: 'covered_overlays',
	shownLayouts: 'shown_layouts',
	layoutRules: 'layout_rules',
	setLayoutRules: 'set_layout_rules',
	setInteractiveRects: 'set_interactive_rects',
	currentWorkArea: 'current_work_area',
	setOverlayWallpaper: 'set_overlay_wallpaper',
	setOverlayDesktop: 'set_overlay_desktop',
	setOverlayFocusable: 'set_overlay_focusable',
	// keep awake (awake.rs; bridge/awake.ts) and widgets' items in the tray menu (tray_items.rs)
	keepAwakeStatus: 'keep_awake_status',
	setKeepAwake: 'set_keep_awake',
	setTrayItems: 'set_tray_items',
	listTrayItems: 'list_tray_items',
	showTrayItem: 'show_tray_item',
	setTrayWidgets: 'set_tray_widgets',
	shareWidgetSensors: 'share_widget_sensors',
	// macOS's own glass behind widgets (macos.rs; bridge/glass.ts)
	setGlass: 'set_glass',
	// the desktop picture as a texture (desktop_picture.rs; bridge/desktopPicture.ts)
	desktopPicture: 'desktop_picture',
	watchDesktopPicture: 'watch_desktop_picture',
	listDisplayNames: 'list_display_names',
	// monitor input-source switcher — DDC/CI VCP 0x60 (ddc.rs, the Monitor Switch widget)
	listMonitorInputs: 'list_monitor_inputs',
	setMonitorInput: 'set_monitor_input',
	setMonitorVolume: 'set_monitor_volume',
	// the Brightness widget (brightness.rs)
	monitorBrightness: 'monitor_brightness',
	setMonitorBrightness: 'set_monitor_brightness',
	// devtools / diagnostics / recovery (command/logging.rs, command/windows.rs, process_diag.rs, log.rs)
	openDevtools: 'open_devtools',
	listWindowLabels: 'list_window_labels',
	openDevtoolsFor: 'open_devtools_for',
	setWindowInteractive: 'set_window_interactive',
	rescueWindows: 'rescue_windows',
	// backend-owned overlay edit mode (command/windows.rs OverlayEditState; bridge/editMode.ts)
	toggleOverlayEdit: 'toggle_overlay_edit',
	getOverlayEdit: 'get_overlay_edit',
	quitFlushed: 'quit_flushed',
	reloadWindow: 'reload_window',
	logDiag: 'log_diag',
	logClient: 'log_client',
	processDiagnostics: 'process_diagnostics',
	setSubsystemProfiling: 'set_subsystem_profiling',
	subsystemTimings: 'subsystem_timings',
	getLogs: 'get_logs',
	// app update check — GitHub latest release vs the running version (command/)
	checkAppUpdate: 'check_app_update',
	// background update check (update.rs): last result + open the release page in the browser
	getAppUpdate: 'get_app_update',
	openUrl: 'open_url',
	// app prefs (update.rs prefs.json): the opt-in background update check
	getAppPrefs: 'get_app_prefs',
	setUpdateCheck: 'set_update_check',
	// global edit-mode hotkey (hotkey.rs): status for any window; studio-only change ("Off" = none)
	getEditHotkey: 'get_edit_hotkey',
	setEditHotkey: 'set_edit_hotkey',
	// log file location / reveal (diag.rs) for the Diagnostics tab
	logFilePath: 'log_file_path',
	revealLogDir: 'reveal_log_dir',
	exportLayout: 'export_layout',
	revealSacksDir: 'reveal_sacks_dir',
	// fonts (command/)
	systemFonts: 'system_fonts',
	// sensors / telemetry demand-gating (sensors.rs)
	setActiveSensors: 'set_active_sensors',
	getSystemSensorCatalog: 'get_system_sensor_catalog',
	// audio spectrum (audio.rs)
	startSpectrum: 'start_spectrum',
	stopSpectrum: 'stop_spectrum',
	listAudioOutputs: 'list_audio_outputs',
	defaultAudioOutput: 'default_audio_output',
	setDefaultAudioOutput: 'set_default_audio_output',
	getAudioVolume: 'get_audio_volume',
	setAudioVolume: 'set_audio_volume',
	setAudioMute: 'set_audio_mute',
	// Home Assistant proxy (ha.rs)
	haConnect: 'ha_connect',
	haDisconnect: 'ha_disconnect',
	listHaEntities: 'list_ha_entities',
	haRegistrySnapshot: 'ha_registry_snapshot',
	haCallService: 'ha_call_service',
	haHistory: 'ha_history',
	haMediaArt: 'ha_media_art',
	saveHaConfig: 'save_ha_config',
	haConfigStatus: 'ha_config_status',
	haTestConnection: 'ha_test_connection',
	// MQTT source (mqtt.rs)
	saveMqttConfig: 'save_mqtt_config',
	mqttConfigStatus: 'mqtt_config_status',
	mqttConnect: 'mqtt_connect',
	mqttDisconnect: 'mqtt_disconnect',
	mqttCatalog: 'mqtt_catalog',
	// stocks source (stocks.rs)
	saveStocksConfig: 'save_stocks_config',
	stocksConfigStatus: 'stocks_config_status',
	stocksConnect: 'stocks_connect',
	stocksDisconnect: 'stocks_disconnect',
	// weather source (weather.rs)
	saveWeatherConfig: 'save_weather_config',
	weatherConfigStatus: 'weather_config_status',
	weatherFindPlaces: 'weather_find_places',
	weatherConnect: 'weather_connect',
	weatherDisconnect: 'weather_disconnect',
	// RSS source (rss.rs)
	saveRssConfig: 'save_rss_config',
	rssConfigStatus: 'rss_config_status',
	rssConnect: 'rss_connect',
	rssDisconnect: 'rss_disconnect',
	// Agenda / ICS source (agenda.rs)
	saveAgendaConfig: 'save_agenda_config',
	agendaConfigStatus: 'agenda_config_status',
	agendaConnect: 'agenda_connect',
	agendaDisconnect: 'agenda_disconnect',
	// AI provider + agent control (llm.rs, control.rs)
	saveLlmConfig: 'save_llm_config',
	llmClearKey: 'llm_clear_key',
	setAgentControl: 'set_agent_control',
	llmConfigStatus: 'llm_config_status',
	llmTestConnection: 'llm_test_connection',
	llmComplete: 'llm_complete',
	llmListModels: 'llm_list_models',
	llmStream: 'llm_stream',
	llmCancel: 'llm_cancel',
	llmTranscribe: 'llm_transcribe',
	llmSynthesize: 'llm_synthesize',
	controlStart: 'control_start',
	controlStop: 'control_stop',
	// Launch at login. These wrap tauri-plugin-autostart but go through our own commands
	// (autostart.rs) so a durable preference is written alongside the OS Run key — the Run key
	// alone doesn't survive a manual install (the NSIS uninstaller wipes it).
	autostartGet: 'get_autostart_enabled',
	autostartSet: 'set_autostart_enabled'
} as const;

/**
 * Payload of `layout_changed`. An app `save_layout` (command/) names the WINDOW that wrote the
 * file (its Tauri label: 'studio', 'main', 'overlay-<key>'…) so an editor can tell its own save from
 * another window's; the file watcher's emit for an external edit carries no payload (`null`).
 */
export type LayoutChangedPayload = { writer?: string } | null;
