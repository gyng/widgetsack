# AGENTS.md

Guidance for AI agents and humans working in this repository. Read this before making
changes. The practices below (TDD, concentric architecture, atomic design, agentic
workflow) are mapped onto the **actual** structure of this project, not described in the
abstract.

---

## 1. What this project is

`widgetsack` (crate name `widgetsack`) is a themable, **Rainmeter-style desktop widget
overlay for Windows**. It puts system meters (CPU total + per-core/freq, GPU/VRAM/clocks/power,
memory + swap totals, disks, network, uptime, battery), clocks, the currently-playing media
track, and Home Assistant controls on a
transparent, click-through overlay across every monitor — and lets you arrange them with a
built-in visual editor (the **studio**).

> Evolved from `nowplaying-widget` (crate `np`). The now-playing widget is still built in,
> now as one registered widget type among many. If you find a stale `np` / `nowplaying-widget`
> reference, it predates the rename.

- **Backend** — Rust: the app in [widgetsack/](widgetsack/) on two Tauri-free crates in
  [crates/](crates/) (`core`, `telemetry`), Tauri v2, edition 2024 (Rust 1.100+).
  Media comes from `win-gsmtc`; system sensors from `sysinfo` + `nvml-wrapper` (NVIDIA,
  best-effort); Home Assistant via `tokio-tungstenite` + `reqwest`. All Windows-only.
- **Frontend** — React 19 + TypeScript in [client/](client/), built with Vite, tested with
  Vitest. Ships as a static SPA loaded by the Tauri webview.
- **Bridge** — Tauri `invoke` (commands) + `emit`/`listen` (events) connect the two.

### Two window roles (memorize this)

[App.tsx](client/src/App.tsx) picks the role by window label and lazy-loads only that role's entry:
[Overlay.tsx](client/src/lib/widgets/overlay/Overlay.tsx) or [Studio.tsx](client/src/lib/studio/Studio.tsx).
Both draw the monitor with the same [Stage.tsx](client/src/lib/widgets/stage/Stage.tsx). Overlays must stay
light: never import editor or Studio code statically from what an overlay loads.

- **Overlay** — transparent, always-on-top, click-through, borderless. One per monitor; the
  primary is the `main` window, secondaries spawn on demand ([overlay.ts](client/src/lib/overlay.ts)
  `reconcileOverlays`). Renders the saved layout passively.
- **Studio** — a normal decorated window (`label === 'studio'`) for the layout designer,
  widget designer, theme editor, and sack import/export. Opened from the tray, a second launch or
  `--studio`; the backend builds/focuses it (main.rs `build_studio_window`).

### Data flow — media (now playing)

```
Windows GSMTC
   │  ManagerEvent / SessionUpdateEvent  (external gsmtc types)
   ▼
listener.rs ── wraps into ──▶ ManagerEventWrapper / SessionUpdateEventWrapper / NpSessionEvent
   │  mpsc channel
   ▼
state.rs::updater(sessions, event) ──▶ (event_type, Option<SessionRecord>)   ← pure reducer
   │     event_type ∈ { "session_create", "session_update", "session_delete", "unsupported" }
   ▼
event.rs::emit_to_bridge ── tauri emit(event_type, record) ──▶ webview
   │
   ▼
lib/components/NowPlaying/source.ts ── listen("session_update"|"session_delete") ──▶ stores.ts
   │   invoke("get_initial_sessions") at startup     │  handleUpdate / handleDelete
   └──────────────────────────────────────▶  mediaStore (external store, localStorage-backed)
                                                  │  useStore / subscribe
                                                  ▼
                              sortSessionsByPriority ──▶ NowPlaying meter (presentational)
```

### Data flow — sensors / telemetry

```
sysinfo / nvml-wrapper (CPU, mem, swap, net, GPU)        Home Assistant (WebSocket + REST)
   │  crates/telemetry sensors.rs::run (1 Hz loop)          │  ha.rs::run
   ▼                                                        ▼
   └────────────▶ Vec<SensorSample { sensor, ts_ms, value: SensorValue }> ◀──── state_to_samples
                              │  tauri emit(TELEMETRY_EVENT = "telemetry", batch)
                              ▼
            lib/telemetry/source.ts ── listen("telemetry") ──▶ core/telemetry.ts TelemetryHub
                              │  (provided via React context, telemetryContext.ts)
                              ▼
                      useSensor(id) hook ──▶ meter components (Gauge / Bar / Sparkline / Cpu / …)
```

### Data flow — layout persistence

```
Studio editor (core/editorReducer via useEditorModel)              widgets.json (app config dir)
   │  usePersistence: invoke("save_layout", json)      │
   ▼                                                    ▼
backend command/layouts.rs writes widgets.json ──▶ notify file watcher ──▶ emit("layout_changed")
                                                                       │
                                          useOverlayInit.ts listens ──┘ ──▶ overlays reload
```

Themes (`themes/*.css`) follow the same write → watch → `themes_changed` → reload pattern.

---

## 2. Repository layout

```
crates/                     Backend code that knows no Tauri: quick to check and test on its own
  core/src/                 What every backend crate shares
    bridge.rs               Event names of the Rust/TypeScript bridge
    log.rs                  Structured LogRecord logging (console, ring buffer, file, studio sink)
    file_io.rs              Filename validation and atomic file replacement
    secure_config.rs        Sealed credential configs (DPAPI; keychain.rs on macOS: AES-GCM, login Keychain key)
    http_response.rs        Bounded HTTP body reads
    integration_task.rs     App-owned worker with serialized ensure/restart/stop
    local_url.rs            URLs of the app's own URI schemes (WebView2 vs WebKit form)
  telemetry/src/            Every sensor source; the app hands it an emit function and the config folder
    lib.rs                  Telemetry: the sources' state, and what a window showing new ids is sent
    demand.rs               Which ids the open windows show; sources wait on it instead of polling it
    samples.rs              SensorSample/SensorValue (mirrored by core/telemetry.ts) + latest-value cache
    sensors.rs              System sensor loop (CPU/mem/net/GPU); macos_sensors.rs, netconn.rs, wifi.rs, …
    ha.rs                   Home Assistant proxy (WS + REST); token stays server-side; pure seams
    mqtt.rs / stocks.rs     Broker proxy / quote poller
    feed.rs                 What weather.rs, rss.rs and agenda.rs share: worker, poll rhythm, config
widgetsack/                 The Tauri app
  src/
    main.rs                 Entry point, AppState, wires channels + Tauri builder + tray + hotkeys
    hotkey.rs               Configurable global edit hotkey (prefs.json `edit_hotkey`, default Ctrl+Alt+E,
                            Ctrl+Alt+W on macOS, "Off" = none): parse/validate seam + runtime re-registration
    listener.rs             Media-session events + the per-platform source (`connect` / `run`)
    event.rs                NpSessionEvent model + emit_to_bridge (Tauri adapter)
    state.rs                SessionRecord + updater() — the pure session reducer
    telemetry.rs            Tauri side of crates/telemetry: its commands, and emitting batches to windows
    llm.rs                  AI-provider proxy (Anthropic/OpenAI/Ollama); API key stays server-side
    media_model.rs          Media-session domain types (mirrored by stores.ts); no platform types
    media_windows.rs        GSMTC adapter (Windows only): converts gsmtc types into media_model.rs
    media.rs                Media transport control + per-session capability flags (GSMTC write side)
    art.rs                  Album-art store + `art` URI-scheme handler — serves covers to the webview
                            (URL form: local_url.rs) instead of shipping bytes through the JSON bridge
    audio.rs                WASAPI loopback FFT → spectrum widget frames over a Tauri Channel
    windowmgr.rs            Foreign-window enumeration + landing-zone snapping (Win32 edge)
    macos.rs                macOS edge: window levels, Spaces, activation, cursor, display identity
    macos_audio.rs          macOS output devices, volume and mute (CoreAudio)
    macos_tap.rs            macOS: what the computer plays, for audio.rs (Core Audio process tap)
    media_macos.rs          macOS now playing: asks Spotify/Music over AppleScript when they announce a change
    menubar.rs              macOS menu bar text + widget panel (client: MenuBarPanel.tsx, MenuBarSettings.tsx)
    display.rs              Friendly monitor names via the Windows CCD API
    desktop_picture.rs      The desktop picture as a texture for GPU effects: `desktoppicture` URI scheme,
                            change watcher; OS calls in desktop_picture_{macos,windows}.rs
    awake.rs                Keeps the computer awake (Keep awake widget), for as long as the app runs
    tray_items.rs           Items that widgets put in the tray menu (client: lib/tray/)
    control.rs              Opt-in localhost agent-control HTTP endpoint (media/HA actuation)
    clickthrough.rs         Per-widget interactive rects + click-through cursor watcher
    process_diag.rs         Host-process CPU/mem snapshot for the studio Diagnostics panel
    browser_watch.rs        Ends WebView2's browser process or a page that stopped without exiting; overlay_recovery.rs
                            then opens the windows again
    watchdog.rs             Main-thread stall watchdog → warn lines in the log when the UI thread stops answering
    command.rs / command/   Capability-specific Tauri handlers (layouts, themes, packages, windows, …)
  tauri.conf.json           Window config, build hooks, bundle settings (product "widgetsack")
  capabilities/             Tauri capability files
  Cargo.toml
client/                     React frontend
  src/
    main.tsx                React root bootstrap (no StrictMode — Tauri effects aren't idempotent)
    App.tsx                 Picks the role by window label; lazy-loads Overlay, Studio or MenuBarPanel
    lib/
      core/                 Framework-agnostic DOMAIN — pure, NO React/Tauri imports, all tested
        layout.ts / layoutTree.ts   v1 + v2 (tree) layout grammar
        editorMode.ts               explicit layout / definition / preview modes and projections
        layoutPersistence.ts        pure Save/Revert write planning
        disposalScope.ts            once-only cleanup, including late-acquired resources
        layoutEdit.ts               pure tree edit ops (insert/move/remove …)
        editorReducer.ts / editorState.ts   selection, modes, undo/redo, saved baseline
        layoutDocument.ts           shared layout decoding + recovery classification
        dropPlan.ts / spacingGuard.ts   where a drag lands and what it shows; spacing limits
        dragPhysics.ts              lean, spring and gap of a dragged widget (screen side: canvas/dragMotion.ts)
        layoutMode.ts / cells.ts    Free, Grid and Flow: what every edit is settled to; the cells of Grid
        nodeName.ts                 what a layout node is called in the Studio
        i18n.ts                     the app's language: `t`, plural forms (see docs/translating.md)
        solve.ts                    layout solver → rects + renderables
        widget.ts                   widget meta API (ConfigField, getMeta, registerMeta)
        sack.ts                     shareable bundles (pack/unpack/mergeLibrary)
        telemetry.ts                TelemetryHub + SensorValue/SensorSample types
        sensors.ts / templates.ts / plugin.ts / tokens.ts / style.ts
        geometry.ts / align.ts / format.ts / migration.ts
        *.test.ts                   co-located tests for every module above
      widgets/              REACT layer
        overlay/                    Overlay.tsx (the overlay window), OverlayEditor.tsx (its edit mode, loaded
                                    on demand), window presentation, click-through rects, init
        stage/                      a monitor's widgets, look and layout; shared by overlay and Studio
        WidgetHost.tsx              container — sensor wiring, drag/resize, selection
        Inspector.tsx / Outline.tsx / WidgetCatalog.tsx / SensorList.tsx / StyleLayer.tsx
        registry.tsx                widget type → component map
        useSensor.ts / telemetryContext.ts / meterProps.ts / ops.ts
        meters/                     presentational widgets (props-only): Gauge, Bar, Sparkline,
                                    Clock, Text, Button, Cpu, NowPlaying, Ha*  (+ *.test.tsx)
        canvas/                     editor hooks: useStageEditor (what both editors share), useEditorModel,
                                    useLayoutSession, usePersistence, useKeyboard, useStudioInit, useCanvasDrag,
                                    editorActions, dragIntent, dropPlacement, … (+ *.test.ts)
        plugins/                    plugin registrations + Tauri command adapters:
                                    home-assistant / now-playing / mqtt / stocks / llm (ai-provider)
      studio/               Studio design system and frame (see docs/dev/design-system.md)
        studio.css / kit.tsx / Dialog.tsx   shared styles, controls and dialog
        Studio.tsx                  the Studio window: owns its state; StudioFrame, LeftColumn, StudioPages,
                                    StudioStageLayer and StudioDialogs are its parts, useAgentStudio is MCP
        Frame.tsx                   top line, bottom line and section navigation
        pages/                      full pages (Themes, Sensors, Saved and shared) + theme editor
        properties/                 the parts of the properties column (used by Inspector)
      llm/                  LLM stream adapter + reusable useLlmChat hook
      audio/                spectrum Channel adapter for the audio FFT stream
      formula/              QuickJS-WASM sandbox engine for user `expr` fields
      windows/              window-presence source (list_windows → telemetry, for appOpen conditions)
      components/NowPlaying/
        source.ts                   Tauri media adapter (listen/invoke)
        priority.ts + .test.ts      pure source-priority sort (domain) + tests
                                    (the cover is now a backend `art://` URL — see art.rs — not raw bytes)
      telemetry/source.ts   Tauri "telemetry" adapter → TelemetryHub
      overlay.ts            Overlay geometry, presentation and reconciliation; compatibility exports
      bridge/               Capability adapters: layouts, themes, studio lifecycle, fonts, app services
      utils/monitor.ts      monitor helpers
    stores/
      stores.ts             mediaStore + TS types mirroring Rust + handle* reducers
      createStore.ts        external-store adapter (useSyncExternalStore) — replaces svelte/store
Cargo.toml                  Workspace root (widgetsack, crates/*) and build profiles
streamdeck/                 The Stream Deck plugin (plain Node, no packages) and its packer; the client's build
                            puts it into the app, widgetsack/src/streamdeck.rs is what it talks to
site/                       The project page (GitHub Pages), published with each release
docs/                       User guides and developer references (dev/architecture.md, dev/ideas.md)
.github/workflows/          CI: test.yml (build+test+clippy+client), build.yml (release)
```

Generated / vendored — **do not hand-edit**: `client/node_modules/`, `target/`,
`widgetsack/gen/`, `widgetsack/capabilities/migrated.json`, `Cargo.lock`,
`client/package-lock.json` (only via the package manager). There is no longer a
`client/.svelte-kit/` — the SvelteKit migration is complete.

---

## 3. Commands

> **Build platforms: Windows (shipping) and macOS (unsigned preview, Apple silicon).** The backend
> builds, tests and runs on both; `win-gsmtc`, WebView2 and Win32 code is `cfg`-gated to Windows, and
> many features are still stubs on macOS. macOS window, Spaces and display code lives in `macos.rs`;
> credentials are sealed with a login-Keychain key (`crates/core/src/keychain.rs`). Widgets with no macOS backend are
> hidden from the palette (`core/platform.ts`): remove a type there when you implement it. The macOS
> download is built in CI on a release tag ([steps](docs/dev/development.md#mac-download)). Both need the [Tauri prerequisites](https://tauri.app/start/prerequisites/).
> The React client and its tests run on any OS.

Shell here is **PowerShell** — chain with `;` or `&&` (pwsh 7 supports both). Avoid `cd`
inside compound commands when using the agent Bash tool (it can trigger a prompt); prefer
the working-directory-aware tools.

### Frontend (`client/`)
Use Tauri CLI **2.12.4**, matching the release workflow and the project's Windows runtime config.
If the globally installed `cargo tauri` is older, use `npx --yes @tauri-apps/cli@2.12.4` in its place
for the Tauri commands below.

| Task | Command |
|------|---------|
| Install deps | `npm ci` (CI) / `npm i` (local) |
| Dev server (browser only) | `npm run dev` |
| Type-check (`tsc --noEmit`) | `npm run check` |
| Lint (must pass with **0 warnings**) | `npm run lint` |
| Auto-fix lint + format | `npm run lint:fix` |
| Format only | `npm run format` |
| Unit/component tests (Vitest) | `npm run test:unit` |
| E2E layout/interaction tests (Playwright, real browser) | `npm run test:e2e` |
| Production build → `client/build` | `npm run build` |

### Backend (repo root)
| Task | Command |
|------|---------|
| Build | `cargo build` |
| Test (all crates) | `cargo test`; one crate: `cargo test -p widgetsack-telemetry` |
| Test the Stream Deck plugin | `node --test streamdeck/plugin.test.mjs` |
| Lint | `cargo clippy` |
| Format (check / fix) | `cargo fmt --check` / `cargo fmt` (default rustfmt) |
| Run full app (dev) | `cargo tauri dev` |
| Run a 2nd dev instance alongside the installed release | `cargo run -- --multi` (or `WIDGETSACK_MULTI=1`) — skips the single-instance lock + isolates config to `<app config>/multi` |
| Release build → `target/release/widgetsack.exe` | `cargo tauri build` |

> ⚠️ **Build order gotcha:** Tauri embeds `client/build` (`frontendDist`), so the frontend
> must be built **before** any `cargo build` / `cargo test` / `cargo clippy`. CI does
> `cd client && npm ci && npm run build` first for exactly this reason. `cargo tauri dev`
> handles this for you via `beforeDevCommand` (`cd ../client && npm run dev`); the dev server
> is pinned to port **1420** (`strictPort`) to match `devUrl` in
> [tauri.conf.json](widgetsack/tauri.conf.json).

### Before you call a change "done"
Run these gates. CI ([.github/workflows/test.yml](.github/workflows/test.yml)) doesn't run on a push to `main`: it is
started by hand before a release, and is the only place the Windows backend tests run:
- Client: `npm run check && npm run lint && npm run test:coverage && npm run build`
- Coverage is a CI gate: run `npm run test:coverage`, not only `test:unit`. The included unit-test
  scope requires 100% coverage; preserve documented IO/E2E exclusions when extracting files.
- Docs freshness (if you touched a widget meta): `npm run check:docs` — fails when
  [docs/widgets.md](docs/widgets.md) drifts from the widget registry; run `npm run gen:docs` to refresh.
- Client E2E (if you touched the studio UI/layout): `npm run test:e2e` — Playwright drives the
  studio in a real browser via the dev Tauri mock ([devMock.ts](client/src/lib/devMock.ts)); it
  catches layout/interaction regressions happy-dom can't. First run: `npx playwright install chromium`.
- Backend (after building the client): `cargo test && cargo clippy --all-targets -- -D warnings`.
  Run it locally on macOS before pushing: the macOS CI job
  ([test-macos.yml](.github/workflows/test-macos.yml)) runs by hand and on others' pull requests only.

---

## 4. Test-Driven Development (TDD)

This codebase already follows a test-first-friendly shape; keep it that way.

**The loop:** Red → Green → Refactor. Write a failing test that states the intent, make it
pass with the simplest code, then refactor under green.

**What this looks like here:**
- **Push logic into pure functions and test those.** The whole of
  [lib/core/](client/src/lib/core/) is framework-agnostic domain code with a co-located
  `*.test.ts` for every module — `layoutEdit`, `solve`, `widget`, `sack`, `telemetry`,
  `geometry`, `align`, `format`, `migration`, `tokens`, `style`, `templates`, `sensors`.
  Other good examples: [priority.ts](client/src/lib/components/NowPlaying/priority.ts)
  (sorting) and [sparklineMath.ts](client/src/lib/widgets/meters/sparklineMath.ts). On the
  Rust side, [state.rs](widgetsack/src/state.rs)'s `updater` is a pure
  `(state, event) -> (kind, delta)` reducer. Pure functions are trivially testable without
  Tauri, GSMTC, sensors, or a window.
- **Co-locate tests** next to source as `*.test.ts` / `*.test.tsx` (Vitest:
  `describe`/`it`/`expect`, globals enabled). Rust unit tests go in a
  `#[cfg(test)] mod tests` block in the same file — see [sensors.rs](crates/telemetry/src/sensors.rs)
  (`percent`, `rate_per_sec`, `core_sensor_id`, sample serialization),
  [ha.rs](crates/telemetry/src/ha.rs) (`ws_url_from`, `state_to_samples`, `entity_from_state`),
  and [clickthrough.rs](widgetsack/src/clickthrough.rs) (`ScreenRect::contains`).
- **Component tests** use `@testing-library/react` with `happy-dom` (setup in
  [test-setup.ts](client/src/test-setup.ts); see
  [WidgetHost.test.tsx](client/src/lib/widgets/WidgetHost.test.tsx) and
  [meters/ha.test.tsx](client/src/lib/widgets/meters/ha.test.tsx)). Test observable behavior
  (rendered text / DOM), not internals.
- When fixing a bug, **first write a test that reproduces it**, then fix.
- Prefer adding a focused test over a manual repro — most logic (priority, layout edits,
  the solver, sensor math, serialization shape) can be exercised without real media,
  hardware, or a window.

### Testing pyramid

Keep the suite bottom-heavy. Choose the lowest layer that can prove the behavior; move upward only
when the risk depends on framework, bridge, browser, or operating-system integration.

1. **Unit / pure-seam tests (most tests).** Exercise `lib/core/*`, reducers, parsers, schedulers,
   geometry/math helpers, serialization contracts, and Rust pure seams directly. These should be
   fast, deterministic, exhaustive around meaningful boundaries, and require no React, Tauri,
   filesystem, network, clock, or hardware unless that dependency is the subject of the seam.
2. **Component / integration tests (fewer tests).** Use Testing Library for observable React
   behavior and focused adapter tests for store, filesystem, event, or command orchestration. Mock
   at the outer boundary (for example Tauri `invoke`/`listen`), not between internal collaborators,
   and verify the data or UI that crosses the boundary.
3. **E2E tests (fewest tests).** Use Playwright for critical studio/overlay journeys whose value
   comes from real browser layout, focus, pointer/keyboard interaction, persistence wiring, or role
   behavior. Cover representative happy paths and high-impact regressions; do not duplicate every
   pure or component-level permutation in E2E.
4. **Manual / hardware smoke checks (exceptional).** Reserve these for Windows APIs, real media,
   GPU/audio/display hardware, or destructive/external integrations that cannot be made
   deterministic. Document the procedure and keep automated pure seams underneath it. Expensive or
   intrusive Rust smoke tests must stay explicitly `#[ignore]` with a reason.

If a behavior can be tested at two layers, prefer the lower layer and keep at most one higher-level
test to prove the wiring. A healthy pyramid has many tiny domain tests, a smaller set of component
and adapter tests, and a compact E2E suite—not the same assertions repeated at every layer.

### Write high-value tests

A test is valuable when it would fail for a plausible user-visible regression and clearly explain
what contract broke. Optimize for defect detection and confidence, not test count or incidental
coverage.

- **Assert behavior and contracts, not implementation.** Prefer returned values, persisted JSON,
  emitted bridge shapes, store snapshots, rendered text/roles, and user interactions. Avoid testing
  private helpers through mocks, exact call sequences that are not contractual, DOM structure added
  only for styling, or broad snapshots that accept unrelated churn.
- **Prove the risk that motivated the change.** A bug test should fail before the fix for the right
  reason. For races and lifecycle bugs, control ordering and assert the harmful outcome cannot occur
  (stale overwrite, duplicate listener, overlapping request, mutation of an old snapshot, leaked
  demand). For bridge changes, assert both serialization shape and the matching consumer contract.
- **Cover meaningful partitions, not permutations.** Usually test the representative success path,
  important boundary values, and distinct failure/recovery paths. Use table-driven tests when the
  same rule has several inputs; do not multiply tests for equivalent cases merely to raise coverage.
- **Keep tests deterministic and isolated.** Control time, randomness, async completion, filesystem
  paths, and event order. Never depend on the public network, local user state, real hardware, test
  execution order, or arbitrary sleeps. Await async work and restore timers, listeners, registries,
  stores, mocks, and temporary files during cleanup.
- **Use the smallest realistic fixture.** Include only the fields needed to expose the behavior,
  while keeping fixtures valid according to the real Rust↔TypeScript or layout/widget contract.
  Prefer builders and focused examples over giant production dumps.
- **Keep assertions precise but resilient.** Assert all outputs that define the contract and no
  irrelevant formatting/order unless it is itself required. Ensure error-path tests verify both the
  error and the safety property—for example that corrupt input does not overwrite a valid file.
- **Avoid low-value tests.** Do not add tests that only prove a mock returned its configured value,
  repeat TypeScript's type checking, exercise framework/library behavior, or mirror the source line
  by line. Delete or consolidate redundant tests when a stronger test subsumes them.
- **Treat test diagnostics as failures to investigate.** Unexpected React `act` warnings, unhandled
  rejections, console errors, leaked timers, and post-test state updates indicate an incomplete or
  racy test even if the runner exits successfully. Fix the lifecycle or await the work; suppress a
  diagnostic only when it is a narrowly identified environment artifact and keep other errors
  visible.

`state.rs::updater` is covered by a `#[cfg(test)] mod tests` block (create/update/delete);
keep it green when you touch the reducer. Pure-seam tests in `sensors.rs` / `ha.rs` show the
same pattern to follow for new seams.

---

## 5. Concentric (clean / onion) architecture

Think in concentric rings. **The dependency rule: source dependencies point inward.**
Inner rings know nothing about outer rings — the domain must not import frameworks.

```
        ┌──────────────────────────────────────────────────┐
        │  Infrastructure / Adapters (outermost)            │
        │  • listener.rs (gsmtc), sensors.rs, ha.rs, event  │
        │  • From<gsmtc::*> wrapper impls                    │
        │  • overlay.ts, components/NowPlaying/source.ts,    │
        │    telemetry/source.ts (Tauri invoke/listen)      │
        │  • createStore.ts localStorage, monitor.ts        │
        │   ┌────────────────────────────────────────────┐  │
        │   │  Application / Orchestration                │  │
        │   │  • main.rs (wires channels + builder)       │  │
        │   │  • command/* (#[tauri::command])           │  │
        │   │  • stores.ts handle*() + mediaStore         │  │
        │   │  • Overlay/Studio.tsx + canvas/ hooks       │  │
        │   │   ┌─────────────────────────────────────┐   │  │
        │   │   │  Domain / Core (innermost)           │   │  │
        │   │   │  • SessionRecord, updater()          │   │  │
        │   │   │  • SensorSample/Value, pure seams    │   │  │
        │   │   │  • lib/core/* (layout, solve, sack,  │   │  │
        │   │   │    widget, telemetry, geometry, …)   │   │  │
        │   │   │  • priority.ts; TS types in stores   │   │  │
        │   │   └─────────────────────────────────────┘   │  │
        │   └────────────────────────────────────────────┘  │
        └──────────────────────────────────────────────────┘
```

**Rules for this repo:**
- **Keep external types at the edge.** The `ManagerEventWrapper` /
  `SessionUpdateEventWrapper` / `ImageWrapper` types in [listener.rs](widgetsack/src/listener.rs),
  with the `From<gsmtc::*>` impls in [media_windows.rs](widgetsack/src/media_windows.rs), are an *anti-corruption layer* — they stop the
  `gsmtc` dependency from leaking inward. `sensors.rs` (wrapping `sysinfo`/`nvml`) and
  `ha.rs` follow the same shape: a thin I/O outer layer plus **pure seam** functions
  (`ws_url_from`, `state_to_samples`, `entity_from_state`, `percent`, `rate_per_sec`) that
  hold the logic and the tests. Preserve this: domain code deals in `widgetsack`'s own
  types and `SensorSample`, never raw `gsmtc::*` / `sysinfo::*` / HA JSON.
- **`crates/*` never depend on Tauri.** They take a closure or a path instead of an `AppHandle`; the
  `#[tauri::command]` wrappers stay in the app. That boundary is what keeps them quick to rebuild.
- **Domain stays pure.** Everything in [lib/core/](client/src/lib/core/), `priority.ts`, and
  `state::updater` takes data in and returns data out — **no I/O, no Tauri, no React, no DOM**.
  New business logic belongs here and should be unit-tested directly. If you reach for
  `invoke`, `listen`, `window`, or a React import inside `lib/core/`, you're in the wrong ring.
- **Side effects live in adapters.** Tauri `emit`/`invoke`/`listen` (`overlay.ts`,
  `components/NowPlaying/source.ts`, `telemetry/source.ts`), `localStorage`
  (`createStore.ts`/`stores.ts`), and window/monitor manipulation (`overlay.ts`,
  `monitor.ts`) are all outer-ring concerns. Don't sprinkle them into domain functions.
- **Integration workers are app-owned.** HA, MQTT, stocks, weather, RSS, and agenda use
  `integration_task.rs` for serialized ensure/restart/stop transitions. Window source cleanup must
  release local subscriptions only; it must not disconnect a shared backend worker. Settings use
  the existing connect command with `restart: true` (studio-only) to replace a worker atomically.
  Package refresh/toggle/install/update/remove share one mutation queue in `plugins/packages.ts`.
  Settings forms use `useSettingsOperations` to prevent old loads, saves, and tests from replacing
  newer edits or showing stale feedback.
- **AI requests own their async lifetime.** `llm/chatSession.ts` keeps the delta listener ready
  before streaming and cancels active turns on reset or final consumer disposal. `useRecording.ts`
  owns pending microphone acquisition and processing for both dictation UIs. Speech synthesis and
  playback share a generation in `llm-tts.ts`; stale work must never play or fall back. Layout
  proposals capture their editor/monitor in `llm-studio.ts` and reject a changed target before apply.
- **React mirror:** presentational meters are inner (pure, props-only); `Overlay.tsx`, `Studio.tsx`, the
  `canvas/` hooks, and stores are the orchestration ring; Tauri API calls are the outer
  ring. See §6.
- **Type-mirroring is a domain contract.** The TS types in
  [stores.ts](client/src/stores/stores.ts) mirror serde-serialized Rust structs in
  [state.rs](widgetsack/src/state.rs) / [listener.rs](widgetsack/src/listener.rs) /
  [media_model.rs](widgetsack/src/media_model.rs), and the
  `SensorSample`/`SensorValue` types in [core/telemetry.ts](client/src/lib/core/telemetry.ts)
  mirror [samples.rs](crates/telemetry/src/samples.rs). Layout/widget/sack JSON is **frontend-owned**
  (`lib/core/`) — the backend only does dumb file I/O for `widgets.json`, `themes/*.css`, and
  `sacks/*.sack.json`. When you change a struct that crosses the bridge, **update both sides
  in the same change.**

---

## 6. Atomic design (frontend components)

Organize React components by composition level, and **separate container (stateful) from
presentational (pure) components**. Current code already models the key split:

| Atomic level | In this repo | Rule |
|--------------|--------------|------|
| **Pages** | [App.tsx](client/src/App.tsx) (studio vs overlay role) | Thin. Just pick the role and lazy-load its entry; no business logic. |
| **Organisms** (containers) | [Overlay.tsx](client/src/lib/widgets/overlay/Overlay.tsx), [Studio.tsx](client/src/lib/studio/Studio.tsx) + `canvas/` hooks | Own editor state (`useEditorState` / `useEditorModel`), wire Tauri events (`useOverlayInit` / `useStudioInit`), persist (`usePersistence`), pass plain props down. |
| **Molecules** (containers) | [WidgetHost.tsx](client/src/lib/widgets/WidgetHost.tsx), `Inspector`, `Outline`, `WidgetCatalog` | Wire one widget's sensor (`useSensor`), drag/resize, selection — then render a pure meter. |
| **Atoms** (presentational) | `meters/*` (`Gauge`, `Bar`, `Sparkline`, `Clock`, `Text`, `Cpu`, `NowPlaying`, `Ha*`) | Driven entirely by props; no store access, no Tauri, no `useSensor`. |

**Guidelines:**
- **Presentational meters stay pure and stateless.** A meter takes its value(s) and config
  as props and renders — it does not read a store, call Tauri, or subscribe to a sensor. The
  container (`WidgetHost`) does the `useSensor` subscription and feeds the meter plain props.
  A type that reads SEVERAL sensors declares a `sensors` map in its meta
  (`WidgetMeta.sensors`: config → named sensor ids); `WidgetHost` resolves it (`useSensorMap`)
  and passes the meter a `sensors` prop (see the stock ticker). A type with bespoke wiring gets
  a sibling container in `widgets/` registered as its component
  ([NowPlayingHost.tsx](client/src/lib/widgets/NowPlayingHost.tsx),
  [AssistantHost.tsx](client/src/lib/widgets/AssistantHost.tsx)). Documented exceptions —
  meters that still self-source because their inputs can't be declared from config: `Cpu`
  (discovers the `cpu.core.*` id set from the hub at runtime), `Spectrum` (streams FFT frames
  over a dedicated Tauri channel), and `Transcribe` (push-to-talk microphone + transcription
  calls). Don't add new ones.
- **Containers own the wiring.** Subscriptions, `invoke`, `listen`, monitor/window controls,
  and persistence belong in `Overlay.tsx`, `Studio.tsx`, the `canvas/` hooks, the Tauri adapters, or the
  store — not in leaf meters.
- **Adding a new widget type** = (1) add a presentational meter under
  [meters/](client/src/lib/widgets/meters/) consuming props, with a co-located test;
  (2) register it in [registry.tsx](client/src/lib/widgets/registry.tsx); (3) declare its
  config/sensor metadata via the [widget.ts](client/src/lib/core/widget.ts) meta API;
  (4) run `npm run gen:docs` — `check:docs` is a CI gate and fails if
  [docs/widgets.md](docs/widgets.md) drifts from the registry. Keep the meter prop-driven;
  let `WidgetHost` bind the sensor.
- **Hooks** carry reusable stateful logic and live next to their consumer (`use*` naming,
  e.g. `useSensor.ts`, `canvas/useKeyboard.ts`). Pure helpers a hook leans on (e.g.
  `dragIntent`, `dropPlacement`, `menuPosition`) live as plain modules with their own tests.

---

## 7. Conventions

### Formatting & linting
- **Frontend:** oxfmt config ([.oxfmtrc.json](client/.oxfmtrc.json)) — **tabs**, single
  quotes, **no trailing commas**, `printWidth: 100`; covers TS/TSX/JSON/CSS/MD/HTML. oxlint
  ([.oxlintrc.json](client/.oxlintrc.json)) enables the `typescript`, `unicorn`, `oxc`, and
  `react` plugins (rules-of-hooks + exhaustive-deps cover the hooks rules), with the
  `correctness` category on plus explicit overrides mirroring the old ESLint
  recommended/react-recommended tiers. **Lint must pass with zero warnings**
  (`--max-warnings=0`). Run `npm run format` / `npm run lint:fix` before committing.
- **TypeScript:** `strict` mode, `checkJs` on, React JSX transform. No new `any` — the few
  existing ones are explicitly oxlint-disabled inline; follow that pattern only when truly
  necessary.
- **Rust:** standard `rustfmt`; keep `cargo clippy` clean (it's a CI gate). Match the
  existing wrapper/`From`-impl and pure-seam style.

### Naming & idioms
- Match the surrounding code's idioms, comment density, and naming. New code should read
  like the file it lives in.
- Components are `PascalCase.tsx` with a sibling `Component.css`; hooks are `use*.ts`; pure
  logic is `camelCase.ts` with a co-located `*.test.ts`.
- Rust enums + `match` are the norm for event handling; prefer exhaustive matches.
- Backend uses `println!`/`eprintln!` freely for trace output; frontend uses `console.*`
  (gate noisy logs behind a debug check).

### Commits
- **Conventional Commits** — observed history: `feat:`, `fix:`, `chore:`. Keep using them.
- **Commit your own finished work without being asked,** and push it to `main` once it is done and
  verified. No pull request: they cost runner time. Use a branch for work that isn't finished yet,
  and fast-forward `main` to it when it is. Nothing tests a push, so the §3 gates are the only check.
- **Commit when a change is verified,** not before: the §3 gates for what you touched pass.
  Don't commit a red tree; if a gate can't be run, say so in the commit body.
- **One logical change per commit.** Keep unrelated fixes, refactors, formatting and doc-only
  edits in separate commits. Stage files explicitly; don't `git add -A` stray local files.
- **Messages:** imperative subject under ~72 characters (`feat: show multiple Claude
  profiles in AI Usage`). Use a body when the reason isn't obvious: what changed, why, and any
  verification limits. AI agents end the message with their `Co-authored-by:` trailer.
- **Never commit** secrets, local layouts/config, `target/`, `client/build/`, logs, or
  `.playwright-mcp/` artifacts.
- **History:** don't amend or rebase commits that have been pushed, don't force-push, and
  don't skip hooks (`--no-verify`).
- **Still ask first** before merging someone else's PR, tagging, or releasing.

---

## 8. Agentic coding workflow

1. **Explore before editing.** Read the relevant files (and this doc's data-flow diagrams)
   before changing anything. Trace a change end-to-end across the Rust↔TS bridge, and know
   whether it touches the studio role, the overlay role, or both.
2. **Plan for non-trivial work.** State the approach, the files involved, and the test you
   will add first.
3. **TDD.** Write/extend the failing test, then implement (§4). Favour putting new logic in
   `lib/core/` or a Rust pure seam so it's testable without a window.
4. **Keep both sides of the bridge in sync.** Any change to an emitted/returned Rust struct
   must be reflected in the matching TS types ([stores.ts](client/src/stores/stores.ts) for
   sessions, [core/telemetry.ts](client/src/lib/core/telemetry.ts) for sensors), and vice
   versa (§5). Event-name strings (`"session_update"`, `"session_delete"`, `"telemetry"`,
   `"layout_changed"`, `"themes_changed"`, `"toggle_edit"`) and command
   names (`"get_initial_sessions"`, `"load_layout"`, `"save_layout"`, `"list_themes"`,
   `"ha_call_service"`, …) must match on both ends.
5. **Make small, focused diffs.** Don't reformat untouched code. Don't add dependencies
   without a clear need — this is a deliberately lean app.
6. **Verify.** Run the gates in §3. The Rust gates cover only the OS you run them
   on: from macOS, say explicitly that the Windows code was not tested.
7. **Report honestly.** If a test fails, show the output. If a step was skipped (e.g.
   Windows-only build), state it. Don't mark something verified that you didn't verify.
8. **Respect generated/vendored paths** (§2) and the platform constraints (§3).

### Reviewing and releasing pull requests

- Read the complete diff and check for malicious or unexpected behavior before running contributor
  code or approving fork CI. Inspect changed workflows, scripts, dependencies, external commands,
  network requests, credential access, and destructive operations where present.
- When the user authorizes merging a reviewed PR, use the normal protected-branch checks. If they
  ask to merge first and fix afterward, land follow-up fixes before releasing. Do not bypass checks.
- Review correctness, regressions, async lifetime, cleanup, and platform integration. Add focused
  regression tests for defects, then verify and fix until no known medium-or-higher issues remain.
  State hardware or platform checks that could not be exercised; do not treat passing unit tests as
  proof of native desktop behavior.
- Credit the original contributor in the README Contributors section and release notes, linking
  their GitHub profile and PR. Preserve authorship when merging.
- When a release is requested, follow the development guide's version, changelog, merge, draft,
  tag, build, installer, and provenance checks. Publish only after the installer is attached.
- After publishing, post a follow-up comment on the original PR when the user requests it. Clearly
  disclose that the comment was generated by AI, thank the contributor, summarize review fixes and
  verification limits, and link the published release. A review alone does not authorize posting.

### Gotchas checklist
- [ ] Built the frontend before running `cargo build/test/clippy`?
- [ ] Updated TS types when a Rust serde struct changed (and event/command name strings)?
- [ ] New logic extracted into a pure `lib/core/` module (or Rust seam) with a test, rather than buried in a `.tsx` file?
- [ ] Presentational meters still prop-driven (no store/Tauri/`useSensor` access)?
- [ ] New or changed English text translated in every `client/src/locales/*.json`? (`locales.test.ts` lists what is missing)
- [ ] New widget type registered in `registry.tsx` and given `widget.ts` meta?
- [ ] `npm run lint` clean (zero warnings) and `cargo clippy` clean?
- [ ] Verified work committed in focused commits and pushed to `main`, without tagging or releasing unasked?
