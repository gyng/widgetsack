# <img src="branding/icon-transparent.png" alt="" width="40" align="top"> widgetsack

<p align="center">
  <img src="docs/img/demo.png" alt="Widget overlay with clocks, system meters, media controls, weather, and Home Assistant tiles." width="900">
</p>

[**Download the latest installer**](https://github.com/gyng/widgetsack/releases/latest)

Widgetsack displays desktop widgets on transparent overlays across Windows monitors.
Widgets show system measurements, clocks, media information, and data from Home Assistant,
MQTT, and stock services.

Use Studio to arrange widgets and configure their data sources. CSS and design tokens
control their appearance. Clicks pass through the overlay to the desktop, except on widget
buttons and controls.

## Features

- **System monitoring:** CPU load and frequency, memory, GPU, disks, network traffic, battery, and process activity.
- **Widgets:** clocks, calendars, weather, media information, timers, task lists, alerts, and stock quotes.
- **Controls:** media playback, volume, audio outputs, monitor inputs, and Home Assistant devices.
- **Layouts:** arrange widgets in rows, columns, grids, or free positions. Each monitor has its own layout.
- **Themes:** change fonts, colors, and spacing. Apply one theme to all monitors or select a theme for each monitor.
- **Agent-assisted design:** ask your agent to build and refine widgets from the built-in meters, live sensors, and CSS.
- **Window zones:** define regions where you can place app windows.

GPU readings currently support NVIDIA GPUs. Media controls work with apps that support Windows media sessions.

See the [widget reference](docs/widgets.md) for the full list of widgets and their settings.

## Getting started

For an update, save your Studio changes and exit Widgetsack from the tray before you run the installer.

1. Install Widgetsack with the [latest installer](https://github.com/gyng/widgetsack/releases/latest).
2. Open **Studio** from the tray icon or Start menu.
3. Select **Layout** at the top of the left column.
4. Select a monitor in the top line.
5. Select **Add** in the left column, then select a widget.
6. Drag the widget to position it. Drag its handles to resize it.
7. Change the widget's settings in the right column.
8. Select **Save** at the bottom right to keep the layout.

Edits appear immediately on the desktop. Select **Revert**, beside **Save**, to restore the saved layout.
Use **Saved and shared** to save a monitor's layout under a name and load it later.

If widgets go blank, right-click the tray icon and choose **Refresh overlays** to rebuild
all monitors from the saved layout. Studio stays open. Use **Re-fit overlays to monitors**
if only the positions are wrong. After a WebView2 renderer or browser crash, Widgetsack
tries automatic recovery after 1, 3, then 10 seconds. Two minutes without a failure or a
manual refresh resets the three-attempt limit shared across monitors.

<p align="center">
  <img src="docs/img/studio.png" alt="Studio with the layout list, canvas, and widget settings" width="900">
</p>

## Dashboard presets

The app includes four dashboard presets:

| Work                                                                                                                          | Gaming                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/img/presets/work.png" width="400" alt="Work preset with agenda, checklist, focus timer, and disk-space alert"> | <img src="docs/img/presets/gaming.png" width="400" alt="Gaming preset with CPU/GPU history, GPU metrics, ping, and now playing"> |
| Agenda, tasks, focus timer, and alerts.                                                                                       | Performance history, GPU stats, latency, and music.                                                                              |

| Home                                                                                                                                                     | Minimal                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/img/presets/home.png" width="400" alt="Home preset with clock, weather, agenda, Home Assistant endpoint health, and household checklist"> | <img src="docs/img/presets/minimal.png" width="400" alt="Minimal preset with time, download speed, CPU history, and an active alert"> |
| Weather, upcoming events, service health, and household tasks.                                                                                           | Time, download speed, CPU history, and alerts when needed.                                                                            |

1. Open **Saved and shared** in Studio.
2. Under **Sacks**, select **Built-in: Starter**, **Built-in: Desktop**, **Built-in: Work**, **Built-in: Gaming**, **Built-in: Home**, or **Built-in: Minimal** to import it.
3. Open **Layout** and select **Add**.
4. Select the dashboard under **My widgets**.
5. Change its settings in the right column.
6. Select **Save**.

Configure Weather and Agenda in **Plugins**. For the Home Assistant health card, enter your server's address.
The screenshots use sample data. New task lists are empty. Alerts appear when their rules match.

## Integrations and plugins

Open **Plugins** to configure Home Assistant, MQTT, weather, calendar feeds, stock quotes, and AI providers.
Widgets that use these services need a configured connection or data source.

Community packages can add templates, themes, and sensor sources:

1. Open **Plugins** and find **Packages**.
2. Enter a GitHub repository or a package URL in **Install a package**.
3. Select **Install**.
4. Turn on the package. Review any access it requests before you accept.

Packages start disabled. Install packages from sources you trust.
Use **Check for updates** to check a package for updates.

## Customization

Use **Themes** to select or edit a theme. To add CSS to one widget, select it and open **Appearance** in the right column.
Use formulas to calculate values or combine sensor readings.
Use **Layout** to arrange your desktop. Use **My widgets** to create reusable widgets. Both show the same catalog and favourites.
See [Layout and My widgets](docs/studio-workflows.md) for starting points, shared edits, and arrangement previews.

See the [theme guide](docs/theming.md) and [templates and formulas](docs/templating.md) for examples.

## Build widgets with your agent

Describe the widget you want in plain language. Your agent can combine built-in meters,
bind available sensors, and adjust layout, labels, and CSS in Studio.

1. Select **MCP** in the top line of Studio, then turn on **Enable MCP**.
2. Select **Copy setup prompt** and paste it into your agent's chat. The agent connects itself. See [Agent connection](docs/mcp.md).
3. Keep Studio open and describe the content, size, and appearance you want. For example:

   > Build a compact CPU and memory row with percentages and sparklines. Match my theme,
   > use readable text, and keep it within a 360 px sidebar. Check for clipping afterward.

4. Review the result. Use **Undo** to reverse a batch or **Save** to keep it.

To create a reusable widget, use **My widgets**, or select items in **Layout** and choose **Save to My widgets**.
Agents can configure Home Assistant, AI providers and other integrations through MCP after you request setup. Saved credentials remain write-only; integration settings save immediately outside layout Undo. Commands still require local activation. The layout tools work with
existing widget types. For a fully custom renderer, add **Custom HTML** and let your agent
write portable HTML/CSS/JavaScript with selected sensors, theme tokens and responsive sizing.
See the [Custom HTML guide](docs/custom-html.md). Adding a new sensor source requires development.

You can also use an external agent through **Settings → Agent connection (MCP)**. Follow the
[connection guide](docs/mcp.md), then ask it to read, edit, verify, and screenshot your layout.
For scheduled prompts and interactive chat widgets, see [AI widgets](docs/ai-widgets.md).

Keep Studio open. MCP layout edits are undoable and remain unsaved until you select **Save**.

Choose reusable [widget design presets](docs/design-presets.md): Transparent, Instrument, or Soft, with Compact, Comfortable, or Large typography. Apply them globally or to one widget/group; manual overrides are preserved by default.

## Settings and troubleshooting

- **Open at login:** turn on this option in **Settings**.
- **Update checks:** turn on automatic checks in **Settings → About**. Open the release page to download an update.
- **Widget layer:** use this option in **Settings** to place widgets below windows, above windows, or behind desktop icons. Choose **On desktop** to keep widgets visible and clickable during Show Desktop / Win+D.
- **Media priority:** use **Plugins → Now Playing** to choose which media source the widget shows.

Press **Ctrl+Alt+E** to turn desktop edit mode on or off.
Use **Ctrl+E** inside a Widgetsack window.
You can change this shortcut or turn it off under **Edit shortcut** in **Settings**. On some keyboard layouts
AltGr is the same as Ctrl+Alt, so the default can block typing characters such as ę or €.

If you cannot click a widget window, press **Ctrl+Alt+Shift+E** to bring it forward and enable clicks.
Open **Settings → Diagnostics** to view logs or copy diagnostics for a bug report.

See [User guides](docs/README.md) for configuration and usage instructions.

## Development

See the [development guide](docs/dev/development.md) for build commands and contribution checks.
The [design system](docs/dev/design-system.md) covers interface conventions.
See the [package authoring guide](docs/dev/plugin-packages.md) to create a plugin package.

## Contributors

- [Kjell Naessens (@naessenskjell)](https://github.com/naessenskjell) — contributed the **On desktop**
  overlay layer in [PR #78](https://github.com/gyng/widgetsack/pull/78).

## License

Licensed under either of

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or
  <http://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or <http://opensource.org/licenses/MIT>)

at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted
for inclusion in the work by you, as defined in the Apache-2.0 license, shall be
dual licensed as above, without any additional terms or conditions.

<p align="center">
  <img src="branding/icon-transparent.png" alt="widgetsack logo — a maneki-neko holding a money sack and a little CRT" width="168" height="168">
</p>
