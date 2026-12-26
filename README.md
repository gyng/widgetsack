# <img src="branding/icon-transparent.png" alt="" width="40" align="top"> widgetsack

Live widgets on your desktop: system readings, clocks, music, weather and your home.

| Basic | Fancy |
| --- | --- |
| <a href="https://github.com/user-attachments/assets/69f1c861-0fb8-4186-b3e6-96bb0d62a1cf"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/img/readme/style-basic.jpg"><img src="https://github.com/user-attachments/assets/a64d4414-5f51-4929-8c5f-1b06e2b8a87b" width="430" alt="Basic: a clock, network graphs, three dials, music and weather in thin white lines"></picture></a> | <a href="https://github.com/user-attachments/assets/9519a1c3-2a35-4179-95af-64713d41fe0b"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/img/readme/style-fancy.jpg"><img src="https://github.com/user-attachments/assets/3e9be03e-e441-4530-bbd8-3f740899101a" width="430" alt="Fancy: the same widgets with an aurora behind them and sparks flying off the dials"></picture></a> |
| **Vector** | **Glass** |
| <a href="https://github.com/user-attachments/assets/27bc76ee-f5b4-42df-83ff-44ebbd2889e2"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/img/readme/style-vector.jpg"><img src="https://github.com/user-attachments/assets/d26550d6-fc18-477c-824c-1c824ab15aac" width="430" alt="Vector: a radar of busy apps, an oscilloscope loop, a terrain of CPU load and a turbine, drawn in glowing lines on black glass"></picture></a> | <a href="https://github.com/user-attachments/assets/bbb74a4e-569d-407e-b73a-011f30c87443"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/img/readme/style-glass.jpg"><img src="https://github.com/user-attachments/assets/7878b396-bc88-45cc-bf42-7b3c80855419" width="430" alt="Glass: the same widgets on panes of clear glass that bend the wallpaper"></picture></a> |

[**Download for Windows**](https://github.com/gyng/widgetsack/releases/latest) · [**Download for Mac**](https://github.com/gyng/widgetsack/releases/latest) · [Guides](docs/README.md) · [Showcase](docs/showcase.md) · [All widgets](docs/widgets.md)

Widgets sit on your wallpaper and stay out of the way: clicks pass through to the desktop, except on
buttons and controls. Free and open source.

In English, Deutsch, Español, Français, Português (Brasil), Русский, 日本語, 한국어 and 简体中文. widgetsack
follows your computer's language, and you can change it in Studio's title bar. AI made the translations:
[corrections are welcome](docs/translating.md).

The Mac version is a preview. It needs Apple silicon and macOS 14.6 or later. It isn't signed by Apple, so macOS blocks it the first time: [how to open it](docs/getting-started.md#on-a-mac).

## Start in a minute

1. Run the [installer](https://github.com/gyng/widgetsack/releases/latest), then open **Studio** from the tray icon. On a Mac, [follow these steps](docs/getting-started.md#on-a-mac).
2. Pick a set to start with. It shows on your desktop straight away.
3. Select **Save and start**.

| Starter | Work |
| --- | --- |
| <img src="docs/img/readme/set-starter.png" width="430" alt="Starter set: time and music on the left, system readings and network speed on the right"> | <img src="docs/img/readme/set-work.png" width="430" alt="Work set: time and agenda on the left, a timer, tasks and alerts on the right"> |
| **Gaming** | **Minimal** |
| <img src="docs/img/readme/set-gaming.png" width="430" alt="Gaming set: time, GPU and history on the left, music and ping on the right"> | <img src="docs/img/readme/set-minimal.png" width="430" alt="Minimal set: time, network speed and CPU history"> |

There are also **Desktop** and **Home** sets, or start empty. The pictures use sample data.

## Make it yours

Drag widgets where you want them: they keep an even gap, and Studio says where each will land. Place them freely,
or switch to **Grid** or **Flow** to have them line up. Add more from the list, select one to change what it shows, or double-click a group to change its parts.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/img/readme/studio.png">
    <img src="docs/img/readme/drag.webp" width="900" alt="Studio: a weather widget is dragged beside the clock, a gauge is added under it, then the clock's group is opened and its date moved above the time">
  </picture>
</p>

Changes show on your desktop as you make them. **Save** keeps them and **Revert** goes back. Each monitor has
its own layout: Studio shows them side by side, and you can drag widgets from one to another. To edit right on the desktop, press **Ctrl+Alt+E**, or **Ctrl+Option+W** on a Mac.

## Change the look

The same widgets in four of the built-in themes:

| Hairline | Pixel Square | Vectorscope | Synthwave |
| --- | --- | --- | --- |
| <img src="docs/img/readme/theme-hairline.png" width="208" alt="Hairline theme: thin white lines"> | <img src="docs/img/readme/theme-pixel-square.png" width="208" alt="Pixel Square theme: pixel lettering and thick dials"> | <img src="docs/img/readme/theme-vectorscope.png" width="208" alt="Vectorscope theme: glowing green lines"> | <img src="docs/img/readme/theme-synthwave.png" width="208" alt="Synthwave theme: pink dials and green labels"> |

Change any theme's font, colors and size, or write your own CSS. See [Themes](docs/theming.md).

## Show off

Glass that bends your wallpaper, readings that throw sparks, a radar that finds busy apps, fireflies that wake when your CPU is busy.

[<img src="docs/img/showcase/overdrive.webp" width="900" alt="An aurora drifts behind the widgets while sparks fly off the dials">](docs/showcase.md)

See the [showcase](docs/showcase.md) for these and how to turn them on.

## What it can show

- **On any screen:** a [Rainmeter](https://www.rainmeter.net/) alternative with a visual editor, and
  one for Übersicht and GeekTool on a Mac. Use it on your main monitor, an ultrawide, or as a sensor panel on a small
  second screen such as the Corsair Xeneon Edge.
- **Your computer:** CPU, memory, GPU, disks, network, battery and busy apps, and a switch that keeps it awake.
  NVIDIA cards also show their power, clock and fan. CPU temperature needs [LibreHardwareMonitor](docs/sensors.md#cpu-temperature).
- **Your day:** clocks, calendar, weather, agenda, tasks, timers and news.
- **Your music:** what is playing in Spotify and other players, with controls, lyrics, volume and audio outputs. A
  spectrum, tempo, key and pitch for [anything that plays](docs/sensors.md#sound).
- **Your home:** Home Assistant sensors, lights and climate, and MQTT.
- **Your controls:** an app launcher, monitor brightness, and a [Stream Deck plugin](docs/stream-deck.md).
- **Anything else:** stocks, AI usage, web pages, or [your own HTML](docs/custom-html.md).

Connect services under **Plugins** in Studio. Passwords and keys are stored encrypted on your computer.

## Let your AI agent build it

Describe what you want, and your own agent, such as Claude Code or Codex, builds it in Studio while you watch:

> Put a system panel in the top right: CPU, memory and GPU, with a small clock above it.

Select **MCP** in Studio, turn on **Enable MCP**, then **Copy setup prompt** and paste it into your agent's chat.
You can undo what it does to your layout, and it is kept only when you save. Anything that runs a command on your
computer waits in Studio's **Inbox** until you allow it. See [MCP](docs/mcp.md).

## Help

- [Getting started](docs/getting-started.md): updating, shortcuts, and what to do when widgets don't respond
- [Guides](docs/README.md): layouts, themes, plugins, formulas and window zones
- [Report a problem](https://github.com/gyng/widgetsack/issues)

## Contribute

See the [development guide](docs/dev/development.md) to build Widgetsack, or
[make a package](docs/dev/plugin-packages.md) of themes and widgets to share.

Thanks to [Kjell Naessens (@naessenskjell)](https://github.com/naessenskjell), who contributed the
**On desktop** widget layer in [PR #78](https://github.com/gyng/widgetsack/pull/78).

## License

Licensed under either of the [Apache License 2.0](LICENSE-APACHE) or the [MIT license](LICENSE-MIT), at your option.
Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by
you, as defined in the Apache-2.0 license, shall be dual licensed as above, without any additional terms or
conditions.

<p align="center">
  <img src="branding/icon-transparent.png" alt="The widgetsack logo: a maneki-neko with a money sack and a little CRT" width="168" height="168">
</p>
