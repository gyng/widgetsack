# Widget reference

<!-- Generated from the widget registry. Edit the generator or metadata, not this file. -->

Use this guide to find a widget and review its settings.

1. Open **Layout** in Studio.
2. Select **Add**.
3. Select a widget from the list.
4. Select the widget on the canvas to open its settings in the Inspector.

Open **Sensors** to find sensor IDs. Configure external data sources in **Plugins**.
The tables include configuration keys for the Inspector.
For the layout file structure, see the [developer reference](dev/layout-format.md).

## System

### Readings — `readings`

<img src="img/widgets/readings.png" width="260" alt="Readings widget">

Choose your own readings: any sensor or formula, as a number, bar or graph, with warning colors.

- **Default size:** 240×94

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `rows` | readings | [{"id":"cpu","sensor":"cpu.total","show":"bar"},{"id":"memory","sensor":"mem.used","show":"bar"},{"id":"uptime","label":"Uptime","sensor":"host.uptime","show":"number"}] |  | What to show, from top to bottom. |
| `across` | number | 1 | min 1, max 6 | Put numbers that follow each other side by side. |
| `smooth` | toggle | false |  | Scroll charts smoothly between samples; respects reduced motion. |
| `seconds` | number | 30 | min 5, step 5 | Seconds of history to show. |
| `cols` | number | 8 | min 1 | How many core charts to put side by side. |

### Sensor History — `history`

<img src="img/widgets/history.png" width="260" alt="Sensor History widget">

Compare sensor histories on one scale, with a threshold band and min/average/max summaries.

- **Default size:** 360×150

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "History" |  | Heading above the comparison chart. |
| `sensorIds` | sensors | "cpu.total,gpu.util" |  | Up to 8 sensors, one line each. Compare sensors with the same units. — Stored as comma-separated sensor IDs. |
| `seconds` | number | 60 | min 5, max 600 | Number of recent samples to display (roughly seconds for 1 Hz system sensors). |
| `fixedScale` | toggle | true |  | Pin the shared range instead of automatically scaling all lines together. |
| `smooth` | toggle | false |  | Blend chart changes between readings. Charts do not animate when reduced motion is on. Recorded values and summaries stay unchanged. |
| `min` | number | 0 |  | Bottom of the fixed chart scale. |
| `max` | number | 100 |  | Top of the fixed chart scale. |
| `showThreshold` | toggle | false |  | Shade the area at or above the threshold. |
| `threshold` | number | 80 |  | Beginning of the shaded warning band. |
| `showStats` | toggle | true |  | Show summaries of each visible history window in the legend. |

### Vector display — `vectordisplay`

<img src="img/widgets/vectordisplay.png" width="260" alt="Vector display widget">

Watch CPU, memory, graphics and network activity on a vector screen.

- **Default size:** 600×400

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `display` | select | "radar" | `radar`, `scope`, `terrain`, `turbine` | Choose how the screen shows activity. |
| `persistence` | select | "auto" | `auto`, `0`, `0.3`, `1.5`, `6` | How long a trace glows after it moves. |
| `phosphor` | select | "auto" | `auto`, `P1`, `P7`, `P3`, `cyan` | Choose the color of the strokes and their afterglow. |
| `lettering` | select | "auto" | `auto`, `strokes`, `pixel` | Choose how letters and numbers are drawn. |
| `glass` | toggle | true |  | Turn off for a transparent background. |

### GPU — `gpu`

<img src="img/widgets/gpu.png" width="260" alt="GPU widget">

Show GPU usage, memory and temperature. NVIDIA cards also report power, clock and fan speed.

- **Default size:** 260×144

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | replace the detected card name |
| `showName` | toggle | true |  | show the GPU model header |
| `color` | color |  |  | utilisation color (blank = theme accent) |

### Disks — `disks`

<img src="img/widgets/disks.png" width="260" alt="Disks widget">

Show used space for each detected drive. Nearly full drives show a warning.

- **Default size:** 240×80

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showBytes` | toggle | true |  | append used/total bytes after the percent |
| `color` | color |  |  | usage bar color (blank = theme accent) |

### Battery — `battery`

<img src="img/widgets/battery.png" width="260" alt="Battery widget">

Show battery charge and charging status or remaining time. A computer without a battery shows “—”.

- **Default size:** 150×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showStatus` | toggle | true |  | show charging / time-remaining under the percent |
| `color` | color |  |  | battery icon fill (blank = theme accent) |

### Bluetooth Batteries — `bluetooth`

<img src="img/widgets/bluetooth.png" width="260" alt="Bluetooth Batteries widget">

Show the battery of Bluetooth headphones, mice, keyboards and controllers that report it.

- **Default size:** 240×72

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showAll` | toggle | true |  | keep showing a device that is not connected, dimmed, with the level it had last |
| `color` | color |  |  | bar color (blank = theme accent) |

### Top Process — `topproc`

<img src="img/widgets/topproc.png" width="260" alt="Top Process widget">

Show the process with the highest CPU, memory, disk activity, or GPU memory usage.

- **Default size:** 200×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `by` | select | "cpu" | `cpu`, `mem`, `disk`, `gpu` | CPU %, RAM, disk I/O, or GPU VRAM (GPU needs an NVIDIA card) |
| `label` | text |  |  | header (defaults to "Top CPU" etc.) |
| `color` | color |  |  | value color (blank = theme accent) |

### Status / Alerts — `alerts`

<img src="img/widgets/alerts.png" width="260" alt="Status / Alerts widget">

Show sensor threshold alerts only when attention is needed; snooze individual alerts.

- **Default size:** 320×150
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "Needs attention" |  | Heading above active alerts. |
| `rules` | text | "cpu.total\|above\|90\|CPU busy;mem.used\|above\|90\|Memory nearly full;disk.c.used.pct\|above\|90\|Disk C nearly full" |  | Separate rules with semicolons: sensor\|above/below\|threshold\|message. Thresholds are inclusive; missing readings do not alert. |
| `snoozeMin` | number | 15 | min 1, max 1440 | Hide an individual alert for this many minutes. |
| `meetingMinutes` | number | 10 | min 0, max 120 | Show upcoming timed events from the configured Agenda feed; 0 disables reminders. |

## Time and tasks

### Clock — `clock`

<img src="img/widgets/clock.png" width="260" alt="Clock widget">

Show the date and time using a configurable format.

- **Default size:** 160×40
- **Intrinsic size:** adjusts to the displayed content.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `format` | text | "HH:mm:ss" |  | moment-style tokens: YYYY MMMM MMM MM M dddd ddd DD D HH H hh h mm m ss s A a; literals in [brackets], e.g. HH:mm:ss or dddd D MMMM |
| `locale` | select |  | `auto`, `en`, `de`, `es`, `fr`, `pt-BR`, `ru`, `ja`, `ko`, `zh` | language of months and days; auto follows widgetsack |
| `zone` | text |  |  | show the time somewhere else, e.g. Tokyo or Europe/Paris (blank = this computer) |
| `label` | text |  |  | caption shown before the time |
| `color` | color |  |  | text color (blank = theme) |

### Analog Clock — `analogclock`

<img src="img/widgets/analogclock.png" width="260" alt="Analog Clock widget">

Show the time on an analog clock with hour, minute, and second hands.

- **Default size:** 120×120

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showSeconds` | toggle | true |  | show the sweeping second hand |
| `showTicks` | toggle | false |  | show minute / hour tick marks around the ring |
| `showNumbers` | toggle | false |  | show the 12 hour numerals |
| `showCap` | toggle | false |  | show a small disc where the hands meet |
| `zone` | text |  |  | show the time somewhere else, e.g. Tokyo or Europe/Paris (blank = this computer) |
| `color` | color |  |  | hour + minute hands, ticks, ring |
| `accent` | color |  |  | second hand color |
| `face` | color |  |  | face fill (default transparent) |
| `lineWidth` | number | 0 | min 0, max 6, step 0.25 | ring and hand thickness in pixels; 0 scales with the dial size |
| `updateMs` | number | 1000 | min 16, step 50 | redraw interval; lower = smoother second hand, higher = lighter |

### Calendar — `calendar`

<img src="img/widgets/calendar.png" width="260" alt="Calendar widget">

Show a month calendar and highlight today. Choose the first weekday and whether to show dates from the next month.

- **Default size:** 220×200

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `firstDay` | select | "Sunday" | `Sunday`, `Monday`, `Tuesday`, `Wednesday`, `Thursday`, `Friday`, `Saturday` | which weekday starts each row |
| `locale` | select | "auto" | `auto`, `en`, `de`, `es`, `fr`, `pt-BR`, `ru`, `ja`, `ko`, `zh` | weekday / month names |
| `weekdayHeader` | toggle | true |  | show the row of weekday names above the grid |
| `continuous` | toggle | false |  | spill dimmed days through the end of next month |
| `highlightToday` | toggle | true |  | mark the current day with the accent color |
| `showTitle` | toggle | true |  | show the month + year heading |
| `color` | color |  |  | today highlight color (blank = theme accent) |

### Agenda — `agenda`

<img src="img/widgets/agenda.png" width="260" alt="Agenda widget">

Show upcoming events from the configured ICS calendar feed.

- **Default size:** 280×260
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `title` | text | "" |  | optional title above the list |
| `maxRows` | number | 6 | min 1, max 20, step 1 | how many upcoming events to show |
| `color` | color |  |  | time / timeline color (blank = theme accent) |

### Countdown — `countdown`

<img src="img/widgets/countdown.png" width="260" alt="Countdown widget">

Count down to a date and time, or alternate Pomodoro work and break periods. Use Timer if you need start and pause controls.

- **Default size:** 170×80
- **Intrinsic size:** adjusts to the displayed content.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `mode` | select | "event" | `event`, `pomodoro` | count down to a date, or run a repeating work/break rhythm |
| `target` | text | "" |  | event mode: a date/time, e.g. 2026-12-31 or 2026-12-31T18:00 |
| `workMin` | number | 25 | min 1, step 1 | pomodoro work length |
| `breakMin` | number | 5 | min 1, step 1 | pomodoro break length |
| `label` | text | "" |  | caption above the remaining time |
| `format` | select | "auto" | `auto`, `dhms`, `hms`, `ms` | event display: auto trims units; dhms/hms/ms are fixed |
| `color` | color |  |  | text color (blank = theme) |
| `countUp` | toggle | false |  | event mode: once the target passes, count the time elapsed since (instead of stopping at 0) |

### Timer — `timer`

<img src="img/widgets/timer.png" width="260" alt="Timer widget">

Use a countdown timer or stopwatch with start, pause, and reset controls. Drag the dial to set up to 60 minutes. Release to start.

- **Default size:** 160×96
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `mode` | select | "countdown" | `countdown`, `stopwatch` | count down from a duration, or up from zero |
| `duration` | number | 300 | min 0 | countdown length in seconds |
| `label` | text | "" |  | header text |
| `style` | select | "digital" | `digital`, `dial` | Dial: drag to set 0–60 minutes; release to start. Countdown only. Use a taller widget (about 220 × 280). |
| `format` | select | "auto" | `auto`, `mm:ss`, `hh:mm:ss`, `ss` | time display format |
| `color` | color | "" |  | text color (blank = theme) |
| `sound` | toggle | true |  | play a sound when a countdown ends |
| `loop` | toggle | false |  | restart automatically when a countdown reaches zero |

### Task Checklist — `checklist`

<img src="img/widgets/checklist.png" width="260" alt="Task Checklist widget">

Persistent task list with checkboxes and add/remove controls; syncs across studio and overlay.

- **Default size:** 270×200
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "Today" |  | Heading above your tasks and completed count. |

### Sticky Note — `note`

<img src="img/widgets/note.png" width="260" alt="Sticky Note widget">

Enter a note on the overlay. The widget keeps the text across restarts.

- **Default size:** 200×140
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `placeholder` | text | "Notes…" |  | shown when the note is empty |
| `color` | color |  |  | the note’s left edge accent |

### World Clock — `worldclock`

<img src="img/widgets/worldclock.png" width="260" alt="World Clock widget">

Show the time in several cities, and how far ahead or behind they are.

- **Default size:** 240×72

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `places` | text | "London, New York, Tokyo" |  | cities or time zones, separated by commas, e.g. London, New York, Asia/Tokyo |
| `format` | text | "HH:mm" |  | HH:mm for 24 hours, h:mm A for 12 hours |
| `showOffset` | toggle | true |  | show the day and the hours ahead or behind |

## Sound and media

### Now Playing — `nowplaying`

<img src="img/widgets/nowplaying.png" width="260" alt="Now Playing widget">

The song or video playing now, with its cover, progress and buttons.

- **Default size:** 160×200
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showArt` | toggle | true |  | show the cover above the title |
| `label` | text |  |  | text shown while nothing is playing |

### Lyrics — `lyrics`

<img src="img/widgets/lyrics.png" width="260" alt="Lyrics widget">

The words of the song that is playing, line by line in time with the music.

- **Default size:** 360×170

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `online` | toggle | false |  | sends the artist, title, album and length of each song to lrclib.net, a free lyrics service |
| `offset` | number | 0 | min -10, max 10, step 0.1 | in seconds; more than 0 shows each line later |
| `lines` | number | 5 | min 1, max 15, step 1 | how many to show, with the current one in the middle |
| `align` | select | "center" | `left`, `center`, `right` | where the lines are |

### Volume — `volume`

<img src="img/widgets/volume.png" width="260" alt="Volume widget">

Adjust or mute the default audio output device.

- **Default size:** 190×36
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `color` | color |  |  | slider color (blank = theme accent) |

### Audio Switcher — `audioswitch`

<img src="img/widgets/audioswitch.png" width="260" alt="Audio Switcher widget">

Select the default audio output device. The widget lists available devices and marks the active one.

- **Default size:** 200×120
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `color` | color |  |  | active-device color (blank = theme accent) |

### Spectrum — `spectrum`

<img src="img/widgets/spectrum.png" width="260" alt="Spectrum widget">

Draw what the computer plays as bars, a line, a ring, a waveform or a scrolling spectrogram.

- **Default size:** 220×90

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `device` | select | "" | (runtime list) — from `audioOutputs` | which audio output to visualise (blank = system default) |
| `scale` | select | "log" | `log`, `linear` | log spreads the low frequencies (musical, default); linear is even Hz/bar |
| `mode` | select | "bars" | `bars`, `mirror`, `line`, `ring`, `wave`, `spectrogram` | mirror grows from the middle; wave is the sound itself; spectrogram scrolls |
| `autoLevel` | toggle | true |  | fill the height however quietly the music plays |
| `peaks` | toggle |  |  | a cap stays for a moment where each bar was |
| `pips` | toggle | false |  | gridline markers at 100 Hz / 1 kHz / 10 kHz |
| `bars` | number | 48 | min 8, max 128, step 1 | number of frequency bars |
| `gap` | number | 0.15 | min 0, max 0.9, step 0.05 | spacing between bars (0..1) |
| `color` | color |  |  | blank = theme accent; the spectrogram has its own colors |

### BPM and Key — `tempo`

<img src="img/widgets/tempo.png" width="260" alt="BPM and Key widget">

Show the tempo and key of the music that is playing, with a dot that beats along.

- **Default size:** 150×60

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `device` | select | "" | (runtime list) — from `audioOutputs` | which sound output to listen to (blank = system default) |
| `showKey` | toggle | true |  | such as A minor; it takes about 5 seconds of music to appear |
| `color` | color |  |  | beat color (blank = theme accent) |

### Note and Pitch — `pitch`

<img src="img/widgets/pitch.png" width="260" alt="Note and Pitch widget">

Show the note that is playing and how far off it is, like a tuner. Works for one voice or instrument at a time.

- **Default size:** 180×80

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `device` | select | "" | (runtime list) — from `audioOutputs` | which sound output to listen to (blank = system default) |
| `a4` | number | 440 | min 400, max 480, step 1 | what the instrument is tuned to; almost always 440 |
| `showHz` | toggle | true |  | 100 cents are a semitone |

### Level Meter — `levels`

<img src="img/widgets/levels.png" width="260" alt="Level Meter widget">

Show how loud the left and right channel are, with the recent peak.

- **Default size:** 220×32

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `device` | select | "" | (runtime list) — from `audioOutputs` | which sound output to listen to (blank = system default) |
| `vertical` | toggle | false |  | bars that stand up instead of lying down |
| `showDb` | toggle | false |  | marks from -48 to 0 dB; 0 is as loud as it can be |
| `color` | color |  |  | bar color (blank = theme accent) |

## Weather and news

### Weather — `weather`

<img src="img/widgets/weather.png" width="260" alt="Weather widget">

The weather where you are, or in another place: now, today’s high and low, and a forecast.

- **Default size:** 220×160

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `place` | place | "" |  | show another place, written "latitude,longitude name", e.g. "51.51,-0.13 London" (blank = your location in Plugins → Weather) |
| `showHiLo` | toggle | true |  | show today’s high / low beside the temperature |
| `showDetail` | toggle | true |  | show the feels-like temperature, humidity and wind line |
| `forecastDays` | number | 5 | min 0, max 7, step 1 | how many days of forecast to show below (0 = off; up to 7) |
| `color` | color |  |  | temperature / icon color (blank = theme accent) |

### Air Quality — `airquality`

<img src="img/widgets/airquality.png" width="260" alt="Air Quality widget">

Show the European Air Quality Index, PM2.5, and UV index for your location or another place.

- **Default size:** 190×86

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `place` | place | "" |  | show another place, written "latitude,longitude name", e.g. "51.51,-0.13 London" (blank = your location in Plugins → Weather) |
| `showPm` | toggle | true |  | show the PM2.5 reading |
| `showUv` | toggle | true |  | show the UV index |
| `color` | color |  |  | AQI band color override (blank = color-coded by band) |

### RSS — `rss`

<img src="img/widgets/rss.png" width="260" alt="RSS widget">

Headlines from the feeds you follow. Click one to read it.

- **Default size:** 260×150
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `title` | text | "" |  | optional title above the list |
| `maxRows` | number | 8 | min 1, max 30, step 1 | how many headlines to show |
| `color` | color |  |  | header / bullet color (blank = theme accent) |

### Stock Ticker — `ticker`

<img src="img/widgets/ticker.png" width="260" alt="Stock Ticker widget">

The price of a stock, fund or cryptocurrency, its change and a chart.

- **Default size:** 180×110

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `symbol` | text | "NVDA" |  | e.g. AAPL, SPY, BTC-USD — must be in the Stocks plugin’s symbol list |
| `label` | text | "" |  | header text (defaults to the symbol) |
| `decimals` | number | 2 |  | price decimal places |
| `showSparkline` | toggle | true |  | show the intraday mini-chart |
| `invertColors` | toggle | false |  | red = up, green = down (East-Asian-market convention) |

## Network

### Connections — `netconn`

<img src="img/widgets/netconn.png" width="260" alt="Connections widget">

Show network connections by process. Include established connections, listening connections, and connections to public IP addresses.

- **Default size:** 240×150

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showListening` | toggle | false |  | include processes that are only LISTENing (accepting inbound), not just active talkers |
| `maxRows` | number | 8 | min 1, max 20, step 1 | how many processes to list (busiest — most public — first) |
| `color` | color |  |  | header / count color (blank = theme accent) |

### Ping — `ping`

<img src="img/widgets/ping.png" width="260" alt="Ping widget">

Check whether a host responds to ping and show its round-trip time. The default host is 1.1.1.1.

- **Default size:** 150×24
- **Intrinsic size:** adjusts to the displayed content.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `host` | text | "1.1.1.1" |  | IP or hostname to ping, e.g. 1.1.1.1 or cloudflare.com |
| `label` | text |  |  | override the shown name (defaults to the host) |
| `color` | color |  |  | up-state color (blank = theme accent) |
| `slowMs` | number | 150 | min 1, step 10 | latency at/above this is shown as "slow" (amber) |

### Wi-Fi — `wifi`

<img src="img/widgets/wifi.png" width="260" alt="Wi-Fi widget">

Show the Wi-Fi network name, signal strength, and connection details. The widget shows “Not connected” when Wi-Fi is disconnected.

- **Default size:** 200×76

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showDetail` | toggle | true |  | show band / channel / generation / RSSI / link rate under the SSID |
| `color` | color |  |  | signal bars color (blank = theme accent) |

## AI

### AI Usage — `aiusage`

<img src="img/widgets/aiusage.png" width="260" alt="AI Usage widget">

Claude and Codex quotas, token activity, credit balances and banked resets, with optional local history graphs and consumption estimates. Add OpenRouter, OMP or custom JSON commands.

- **Default size:** 265×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `providerIcons` | toggle | true |  | Monochrome provider marks replace names in Compact and accompany names in Detailed. Choose each mark in the provider row. |
| `layout` | select | "compact" | `detailed`, `compact`, `minimal` | Detailed shows full readings; Compact wraps readings by provider; Minimal hides reading labels. Provider rows can override Detailed or Compact. |
| `minimalIcons` | toggle | false |  | Optional provider icons instead of hiding labels entirely. |
| `showHeader` | toggle | false |  | Optional heading above the provider rows. |
| `label` | text | "AI Usage" |  | Widget heading. |
| `providers` | usageProviders | [{"icon":"auto","settings":{"session":{},"week":{},"other":{},"tokens":{},"credits":{},"banked":{},"graph":{},"eta":{},"resets":{}},"labels":{},"order":["session","week","other","tokens","credits","banked","graph","eta","resets"],"id":"codex","source":"codex","label":"Codex","enabled":true,"command":"","env":"OPENROUTER_API_KEY","account":"","compact":"inherit","session":true,"week":true,"other":false,"tokens":false,"credits":false,"banked":true,"eta":false,"resets":false,"graph":false},{"icon":"auto","settings":{"session":{},"week":{},"other":{},"tokens":{},"credits":{},"banked":{},"graph":{},"eta":{},"resets":{}},"labels":{},"order":["session","week","other","tokens","credits","banked","graph","eta","resets"],"id":"claude","source":"claude","label":"Claude","enabled":true,"command":"","env":"OPENROUTER_API_KEY","account":"","compact":"inherit","session":true,"week":true,"other":false,"tokens":false,"credits":false,"banked":true,"eta":false,"resets":false,"graph":false}] |  | Codex and Claude are enabled initially. Add providers, override commands and choose visible readings independently. |
| `interval` | number | 900 | min 60, max 3600 | Backend requests are shared for 60 seconds across windows. Default: fifteen minutes. |
| `timeout` | number | 20 | min 5, max 60 | Maximum duration of each provider refresh. |

### AI Chat — `aichat`

An interactive chat with your configured AI provider. Send messages, stop a reply, or clear the conversation. Chat is shared within each window.

- **Default size:** 360×300
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "AI Chat" |  | Header displayed above the conversation. |

### AI Prompt — `assistant`

Run a saved prompt with live sensor readings, manually or on an interval or cron schedule. Displays the latest response; use AI Chat for conversations.

- **Default size:** 280×96
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `prompt` | text | "Summarize my system status in one short, friendly sentence." |  | what to ask the AI (your live sensors are included automatically) |
| `schedule` | text | "10m" |  | Interval: 30s, 5m, 2h (15s minimum). Cron: minute hour day month weekday, e.g. 0 9 * * * for 09:00 local time. Blank or manual disables automatic runs. Runs while the overlay is open; Studio refreshes manually. |
| `sensors` | text | "auto" |  | comma-separated sensor ids to feed the prompt, or "auto" |
| `speak` | toggle | false |  | speak each update (TTS) |
| `label` | text | "AI Prompt" |  | header text |
| `color` | color | "" |  | text color (blank = theme) |

## Controls

### App Launcher — `launcher`

<img src="img/widgets/launcher.png" width="260" alt="App Launcher widget">

Your apps, folders and websites as a row or grid of icons. Click one to open it.

- **Default size:** 320×84
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `items` | launcher | [] |  | what to show, in order |
| `size` | number | 48 | min 16, max 128, step 4 | in pixels |
| `cols` | number | 0 | min 0, max 40, step 1 | 0 = as many as fit |
| `labels` | toggle | true |  | under each icon |

### Button — `button`

<img src="img/widgets/button.png" width="260" alt="Button widget">

Open an app, folder or website, control media, or run Home Assistant actions with a click.

- **Default size:** 90×44
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "Tap" |  | text on the button |
| `actions` | macro | [] |  | what a click does, in order. domain "open", service "target", data {"target": "https://…"} opens an app, folder or address; domain "media" is playpause, next or previous; anything else is a Home Assistant service (put entity_id in data) |
| `tray` | toggle | false |  | adds the button to the tray icon's right-click menu too (on a Mac, the menu bar icon) |

### Brightness — `brightness`

<img src="img/widgets/brightness.png" width="260" alt="Brightness widget">

Dim or brighten a monitor. An external monitor needs DDC/CI, which is a setting in its own menu.

- **Default size:** 190×36
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `monitor` | select |  | (runtime list) — from `displayNames` | which monitor to control (blank = the primary monitor) |
| `label` | text |  |  | a name to show, for more than one monitor |
| `color` | color |  |  | slider color (blank = theme accent) |

### Keep awake — `keepawake`

<img src="img/widgets/keepawake.png" width="260" alt="Keep awake widget">

Stop the computer from falling asleep, until you turn it off or for a set time. It is also in the tray menu, or on a Mac in the menu bar.

- **Default size:** 190×36
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "Keep awake" |  | its name here and in the tray menu |
| `minutes` | number | 0 | min 0, max 10080, step 15 | 0 keeps it on until you turn it off or quit widgetsack |
| `screen` | toggle | true |  | off: the screen may turn off while the computer stays awake |
| `tray` | toggle | true |  | adds the switch to the tray icon's right-click menu too (on a Mac, the menu bar icon) |
| `trayIcon` | toggle | false |  | adds a cup to the tray (on a Mac, the menu bar); click it to turn this on or off |
| `iconOn` | icon | "" |  | your own picture, or SVG code from an agent (blank = a cup); a Mac tints one-color shapes, Windows shows it as it is |
| `iconOff` | icon | "" |  | your own picture, or SVG code from an agent (blank = a cup); a Mac tints one-color shapes, Windows shows it as it is |
| `color` | color | "" |  | color while on (blank = theme accent) |

## Home Assistant

### HA Sensor — `ha.sensor`

<img src="img/widgets/ha.sensor.png" width="260" alt="HA Sensor widget">

A Home Assistant sensor, such as temperature, humidity or power, with its unit.

- **Data:** Structured sensor data.
- **Default size:** 150×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Binary Sensor — `ha.binary_sensor`

<img src="img/widgets/ha.binary_sensor.png" width="260" alt="HA Binary Sensor widget">

A Home Assistant on/off sensor, such as a door, window or motion sensor.

- **Data:** Structured sensor data.
- **Default size:** 150×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Light — `ha.light`

<img src="img/widgets/ha.light.png" width="260" alt="HA Light widget">

Turn a Home Assistant light on or off and set its brightness.

- **Data:** Structured sensor data.
- **Default size:** 120×56
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |
| `showBrightness` | toggle | true |  | show a brightness slider under the on/off toggle |

### HA Switch — `ha.switch`

<img src="img/widgets/ha.switch.png" width="260" alt="HA Switch widget">

Turn a Home Assistant switch or smart plug on or off.

- **Data:** Structured sensor data.
- **Default size:** 120×48
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Fan — `ha.fan`

<img src="img/widgets/ha.fan.png" width="260" alt="HA Fan widget">

Control a Home Assistant fan: on, off and speed.

- **Data:** Structured sensor data.
- **Default size:** 150×56
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |
| `showSpeed` | toggle | true |  | show a fan-speed slider |
| `showOscillate` | toggle | true |  | show an oscillation on/off control |

### HA Climate / A-C — `ha.climate`

<img src="img/widgets/ha.climate.png" width="260" alt="HA Climate / A-C widget">

A Home Assistant thermostat: target temperature, mode and fan.

- **Data:** Structured sensor data.
- **Default size:** 170×92
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |
| `showMode` | toggle | true |  | show the HVAC mode control (heat / cool / off …) |
| `showTemp` | toggle | true |  | show the target-temperature − / + buttons |
| `showFan` | toggle | true |  | show the fan-mode picker |

### HA Cover — `ha.cover`

<img src="img/widgets/ha.cover.png" width="260" alt="HA Cover widget">

Open, close or position Home Assistant blinds, curtains or a garage door.

- **Data:** Structured sensor data.
- **Default size:** 150×76
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |
| `showButtons` | toggle | true |  | show open / stop / close buttons |
| `showPosition` | toggle | true |  | show a 0–100 % position slider |

### HA Lock — `ha.lock`

<img src="img/widgets/ha.lock.png" width="260" alt="HA Lock widget">

Lock or unlock a Home Assistant lock.

- **Data:** Structured sensor data.
- **Default size:** 120×48
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Scene — `ha.scene`

<img src="img/widgets/ha.scene.png" width="260" alt="HA Scene widget">

Start a Home Assistant scene or script.

- **Data:** Structured sensor data.
- **Default size:** 130×40
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Input — `ha.input`

<img src="img/widgets/ha.input.png" width="260" alt="HA Input widget">

Change a Home Assistant helper: a toggle, number or choice.

- **Data:** Structured sensor data.
- **Default size:** 160×48
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |

### HA Media Player — `ha.media_player`

<img src="img/widgets/ha.media_player.png" width="260" alt="HA Media Player widget">

Control a Home Assistant media player: play, pause, skip and volume.

- **Data:** Structured sensor data.
- **Default size:** 240×120
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text |  |  | caption (blank = the entity’s friendly name) |
| `showTransport` | toggle | true |  | show previous / play-pause / next buttons |
| `showVolume` | toggle | true |  | show a volume slider |

## Basics

### Text — `text`

<img src="img/widgets/text.png" width="260" alt="Text widget">

Show a formatted sensor value with an optional label and inline history sparkline. Formats include percentages, rates, bytes, durations, and integers.

- **Data:** Numeric sensor. Default: `net.down`.
- **Default size:** 100×18
- **Intrinsic size:** adjusts to the displayed content.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "↓" |  | prefix shown before the value |
| `format` | text | "rate" |  | percent \| rate (binary bytes/s) \| rate-short (one decimal / three significant figures, e.g. 1.2M/s) \| bytes \| duration \| integer; else raw |
| `value` | expr |  | → text | template: text + {expressions}, e.g. CPU {round(cpu.total)}% · {bytes(mem.used.bytes)} |
| `color` | color |  |  | text and inline graph color (blank = theme) |
| `showSparkline` | toggle | false |  | Show the bound sensor history beside its current value. |
| `sparklineSeconds` | number | 60 | min 5, max 600 | History window for the inline graph, in seconds. |
| `sparklineWidth` | number | 40 | min 24, max 160, step 4 | Inline graph width in pixels. |
| `sparklineStretch` | toggle | false |  | Expand the inline graph to fill the space beside the value instead of using a fixed width. |
| `sparklineSmooth` | toggle | true |  | Scroll recorded samples left between readings. Enabled by default; respects reduced motion. |
| `sparklineDelay` | number | 1.5 | min 1, max 10, step 0.5 | Smooth playback delay. Buffers recorded data; does not shorten the selected history window. |
| `sparklineScale` | select | "auto" | `auto`, `percent` | Auto for rates and unbounded values; percent fixes the graph to 0–100 for percentage readings. |

### Image — `image`

<img src="img/widgets/image.png" width="260" alt="Image widget">

Show an image from an HTTPS URL, data URL, or file in the wallpapers folder, or every picture in that folder in turn.

- **Default size:** 200×150

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `src` | text | "" |  | an image URL (https:// or data:), or a filename in your wallpapers folder |
| `slideshow` | toggle |  |  | show the pictures of your wallpapers folder in turn, instead of the source |
| `every` | number | 30 | min 3, max 86400 | how long each picture of the slideshow stays |
| `shuffle` | toggle |  |  | show the pictures in a random order |
| `alt` | text | "" |  | accessible description (screen readers) |
| `fit` | select | "contain" | `contain`, `cover`, `fill`, `none` | how the image fills the box (contain = whole image, cover = fill + crop) |

### Gauge — `gauge`

<img src="img/widgets/gauge.png" width="260" alt="Gauge widget">

Show a numeric sensor as an arc, circle, bar, segmented gauge, or needle dial. The default range is 0–100%.

- **Data:** Numeric sensor. Default: `cpu.total`.
- **Default size:** 110×110

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "CPU" |  | caption shown with the value |
| `unit` | text | "%" |  | suffix after the value, e.g. % or °C |
| `min` | number | 0 |  | value mapped to an empty gauge |
| `max` | number | 100 |  | value mapped to a full gauge |
| `value` | expr |  | → number | overrides the sensor, e.g. round(mem.used, 0) or cpu.total / 2 |
| `minExpr` | expr |  | → number (sets `min`) | a formula for the empty-gauge value (overrides min) |
| `maxExpr` | expr |  | → number (sets `max`) | a formula for the full-gauge value (overrides max) |
| `color` | color |  |  | fill color of the arc (blank = theme accent) |
| `track` | color |  |  | color of the unfilled arc |
| `style` | select | "arc" | `arc`, `circle`, `linear`, `pips`, `needle` | arc ring (default), closed circle, linear bar, discrete pips, or analog needle dial |
| `direction` | select | "arc" | `arc`, `ltr`, `rtl`, `btt`, `ttb` | pips + linear styles only: arc keeps pips on the ring; ltr/rtl/btt/ttb lay the bar or pip row along an axis |
| `pips` | number | 10 | min 3, max 40, step 1 | pips style only: number of segments |
| `sweep` | number | 270 | min 90, max 360, step 15 | arc/pips/needle styles: arc span in degrees (180 = semicircle); the gap stays centred at the bottom |

## Extras

### Process Watcher — `procwatch`

<img src="img/widgets/procwatch.png" width="260" alt="Process Watcher widget">

Show whether a named process is running. Combine CPU and memory usage across its instances.

- **Default size:** 200×44

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `name` | text | "chrome.exe" |  | executable name, e.g. chrome.exe, obs64.exe, Spotify.exe |
| `label` | text |  |  | override the shown name (defaults to the process) |
| `color` | color |  |  | running-state color (blank = theme accent) |

### Recycle Bin — `recyclebin`

<img src="img/widgets/recyclebin.png" width="260" alt="Recycle Bin widget">

Show the Recycle Bin item count and size. Set a size threshold for a warning.

- **Default size:** 150×48

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `color` | color |  |  | icon color (blank = theme accent) |
| `warnGb` | number | 0 | min 0, step 1 | highlight when the bin reaches this many GB (0 = never) |

### Sun & Moon — `sunmoon`

<img src="img/widgets/sunmoon.png" width="260" alt="Sun & Moon widget">

Show sunrise and sunset for your location or another place. Show the current moon phase and illumination.

- **Default size:** 210×64

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `place` | place | "" |  | show another place, written "latitude,longitude name", e.g. "51.51,-0.13 London" (blank = your location in Plugins → Weather) |
| `showSun` | toggle | true |  | show today’s sunrise + sunset times |
| `showMoon` | toggle | true |  | show the current moon phase + illumination |
| `color` | color |  |  | sun / moon icon color (blank = theme accent) |

### App Audio / Microphone — `audiomixer`

<img src="img/widgets/audiomixer.png" width="260" alt="App Audio / Microphone widget">

Independent app-session volume and mute, plus default communications microphone mute.

- **Default size:** 340×200
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `showMicrophone` | toggle | true |  | Show mute status and a toggle for the default communications microphone. |

### Service Health — `servicehealth`

<img src="img/widgets/servicehealth.png" width="260" alt="Service Health widget">

HTTP/HTTPS endpoint status, latency, and certificate expiry. Checks pause while hidden, unless shared as a sensor.

- **Default size:** 260×85

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "Service health" |  | Name of the service being monitored. |
| `sensorName` | text |  |  | Shares the result as a sensor, for readings and the menu bar: "build" becomes widget.build. Use a–z and digits. Blank = not shared. |
| `url` | text | "" |  | HTTP or HTTPS health endpoint. Tries HEAD, then GET if unsupported; reads headers only and reports redirects without following them. |
| `interval` | number | 60 | min 15, max 3600 | Seconds between checks; requests time out after 10 seconds. |
| `slowMs` | number | 1000 | min 1 | Mark responses at or above this latency as slow. |
| `warnDays` | number | 14 | min 0 | Warn when the HTTPS certificate expires within this many days. Unavailable for plain HTTP. |

### Transcribe / Translate — `transcribe`

Select the microphone to record speech. Select it again to stop and transcribe. Configure an OpenAI-compatible AI Provider. Translation and speech playback are optional.

- **Default size:** 320×120
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `mode` | select | "transcribe" | `transcribe`, `translate` | transcribe speech, or transcribe then translate. Click the mic to talk (push-to-talk — never always-listening). |
| `targetLang` | text | "English" |  | target language for translate mode (e.g. English, Spanish, 日本語) |
| `sourceLang` | text | "auto" |  | a hint for accuracy, or "auto" to detect (e.g. auto, en, ja, es) |
| `audioSource` | select | "" | (runtime list) — from `microphones` | which microphone to record from (blank = system default) |
| `model` | text | "" |  | blank = the one in the AI provider settings |
| `speak` | toggle | false |  | speak the result (TTS) |
| `label` | text | "" |  | header text |
| `color` | color | "" |  | text color (blank = theme) |

### CLI Command — `command`

<img src="img/widgets/command.png" width="260" alt="CLI Command widget">

Run a configured shell command (PowerShell, or zsh on macOS) and show its output and exit status. Select Run to start. Execution stops after 30 seconds.

- **Default size:** 360×220
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "CLI Command" |  | Header displayed above the output. |
| `command` | text | "" |  | Command or script to run when you press Run. Executes with your user permissions. |
| `sensorName` | text |  |  | Shares the result as a sensor, for readings and the menu bar: "build" becomes widget.build. Use a–z and digits. Blank = not shared. |

### Monitor Switch — `monitorswitch`

<img src="img/widgets/monitorswitch.png" width="260" alt="Monitor Switch widget">

Switch monitor inputs and show the current source. Enable DDC/CI in the monitor settings. Available input codes depend on the monitor.

- **Default size:** 220×150
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `monitor` | select |  | (runtime list) — from `displayNames` | which monitor to control (blank = the primary monitor) |
| `sources` | monitorSources |  |  | pick which inputs to show and rename them (blank = show all detected) — Each source can also carry a volume (0–100, e.g. 0x12=NS2@20) applied when switching to it — only while "volume target" is not off. |
| `label` | text |  |  | title override (blank = the monitor’s name) |
| `sensorName` | text |  |  | Shares the result as a sensor, for readings and the menu bar: "build" becomes widget.build. Use a–z and digits. Blank = not shared. |
| `showCurrent` | toggle | true |  | highlight the currently-selected input |
| `showStats` | toggle | false |  | show the current resolution + refresh rate |
| `compact` | toggle | false |  | show a compact list instead of large touch buttons |
| `color` | color |  |  | active-source color (blank = theme accent) |
| `volumeTarget` | select | "off" | `off`, `system`, `monitor` | what a source’s paired volume changes when you switch (off = volumes are ignored) — The paired volume is the @NN in sources. system = the Windows master volume, set after the switch; monitor = the monitor’s own speakers over DDC/CI, set just before the switch. |
| `volumeDevice` | select |  | (runtime list) — from `audioOutputs` | which Windows output’s volume to set (blank = whatever is the default output at the time) |

### Web Frame — `iframe`

<img src="img/widgets/iframe.png" width="260" alt="Web Frame widget">

Show a web page in a frame. Enable interaction to use its controls.

- **Default size:** 320×240
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `url` | text | "" |  | bare domains get https://; only https:// loads (the CSP blocks plain http://); javascript:/data: are rejected |
| `title` | text | "" |  | accessible label for the frame (screen readers / tooltip) |
| `refresh` | number | 0 | min 0, max 3600, step 5 | auto-reload interval in seconds (0 = never); reloads cost CPU/network |
| `scroll` | toggle | false |  | allow scrolling inside the frame |
| `interact` | toggle | false |  | off: clicks pass through to the desktop; on: the frame catches clicks (passive overlay only — dragging always works in edit mode) |
| `sandbox` | toggle | true |  | recommended: isolates the page (scripts only, no parent/popups/top-nav) — Turn off only for a trusted page needing same-origin features (e.g. a Home Assistant login). |
| `referrerPolicy` | select | "no-referrer" | `no-referrer`, `origin`, `same-origin` | what Referer the embedded page sees (no-referrer leaks nothing) |
| `timeoutMs` | number | 6000 | min 1000, max 30000, step 500 | how long to wait for a load before showing a 'blocked or unreachable' hint |

### Custom HTML — `customhtml`

<img src="img/widgets/customhtml.png" width="260" alt="Custom HTML widget">

Build a portable isolated widget with HTML, CSS, JavaScript, theme tokens and selected sensors.

- **Default size:** 320×100
- **Controls:** available on the desktop.

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `title` | text | "Custom HTML widget" |  | Accessible frame title. |
| `html` | text | "<main><span>CPU</span><strong id=\"value\">—</strong></main>" |  | Body markup, saved with the widget. Inline data images and SVG are supported. |
| `css` | text | "main { height: 100%; display: flex; align-items: center; gap: var(--np-row-gap); } span { color: var(--np-label); } strong { color: var(--np-fg); font-size: var(--np-text-heading); font-variant-numeric: tabular-nums; }" |  | Document styles. Use inherited --np-* theme tokens for a consistent look. |
| `javascript` | text | "widgetsack.subscribe(({ sensors }) => { const value = sensors['cpu.total']?.value; document.querySelector('#value').textContent = value?.kind === 'scalar' ? Math.round(value.value) + '%' : '—'; });" |  | Isolated module. Use widgetsack.subscribe(state => …) for selected sensors, theme tokens and viewport size. |
| `sensorIds` | text | "cpu.total" |  | Comma or newline separated sensor IDs; only these sensors are exposed (maximum 32). |
| `interact` | toggle | false |  | Catch mouse clicks in the overlay. Off passes clicks through to the desktop. |

### Zone — `zone`

<img src="img/widgets/zone.png" width="260" alt="Zone widget">

Define an area for application windows. Hold Shift while dragging a window into it to snap. The zone is hidden on the overlay.

- **Default size:** 600×400

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `matchExe` | text | "" |  | auto-arrange: snap a window of this exe here, e.g. Spotify.exe (blank = drag-only) |
| `matchClass` | text | "" |  | optional window-class glob refiner, e.g. Chrome_WidgetWin_1 |
| `matchTitle` | text | "" |  | optional title glob refiner, e.g. *Gmail* |

### Spacer — `spacer`

<img src="img/widgets/spacer.png" width="260" alt="Spacer widget">

Reserve empty space between widgets. Studio shows an outline while editing.

- **Default size:** 60×40

_No configurable fields._


## Legacy

### Bar — `bar`

<img src="img/widgets/bar.png" width="260" alt="Bar widget">

Show one numeric sensor as a horizontal or vertical bar.

- **Data:** Numeric sensor. Default: `mem.used`.
- **Default size:** 140×16

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `label` | text | "MEM" |  | caption shown beside the bar |
| `min` | number | 0 |  | value mapped to an empty bar |
| `max` | number | 100 |  | value mapped to a full bar |
| `value` | expr |  | → number | overrides the sensor, e.g. clamp(cpu.total, 0, 100) |
| `minExpr` | expr |  | → number (sets `min`) | a formula for the empty-bar value (overrides min) |
| `maxExpr` | expr |  | → number (sets `max`) | a formula for the full-bar value (overrides max) |
| `orientation` | select |  | `horizontal`, `vertical` | fill direction |
| `color` | color |  |  | fill color (blank = theme accent) |
| `track` | color |  |  | color of the unfilled track |

### Sparkline — `sparkline`

<img src="img/widgets/sparkline.png" width="260" alt="Sparkline widget">

Show sensor history as a line, area chart, or histogram.

- **Data:** Sensor history. Default: `cpu.total`.
- **Default size:** 140×30

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `smooth` | toggle | false |  | Play buffered recorded samples smoothly. Respects reduced motion; recorded values stay unchanged. |
| `smoothDelay` | number | 1.5 | min 1, max 10, step 0.5 | Playback delay for smooth charts. Buffers recorded samples so the right edge has known data. History duration stays unchanged. |
| `seconds` | number | 60 | min 5, step 5 | seconds of history to show |
| `color` | color |  |  | line / bar color (blank = theme accent) |
| `fill` | toggle |  |  | fill the area under the line |
| `histogram` | toggle |  |  | draw bars instead of a line |
| `axis` | toggle | true |  | show a baseline axis line under the bars (histogram mode) |
| `barGap` | number | 0.2 | min 0, max 0.9, step 0.05 | gap between histogram bars, 0–0.9 of a slot (0 = touching) |
| `lineWidth` | number |  | min 0.5, step 0.5 | stroke thickness (line mode) |

### CPU — `cpu`

<img src="img/widgets/cpu.png" width="260" alt="CPU widget">

Show CPU usage as per-core charts or one combined gauge. Readings replaces this widget.

- **Default size:** 160×90

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `smooth` | toggle | false |  | Play buffered per-core samples smoothly; respects reduced motion. |
| `smoothDelay` | number | 1.5 | min 1, max 10, step 0.5 | Playback delay for smooth charts. Buffers recorded samples so the right edge has known data. History duration stays unchanged. |
| `mode` | select | "cores" | `cores`, `combined` | per-core sparkline grid vs one combined gauge |
| `per` | select | "thread" | `thread`, `core` | chart every thread, or average the threads of each physical core |
| `seconds` | number | 30 | min 5, step 5 | seconds of history to show |
| `label` | text |  |  | caption for the combined gauge |
| `cols` | number | 8 | min 1 | columns in the per-core grid (blank = 8; clamped to the core count) |
| `histogram` | toggle |  |  | draw bars instead of lines |
| `lineWidth` | number |  | min 0.5, step 0.5 | per-core stroke thickness |
| `color` | color |  |  | line / gauge color (blank = theme accent) |

### System monitor — `system`

<img src="img/widgets/system.png" width="260" alt="System monitor widget">

Show CPU, memory, swap, GPU and VRAM use together, with optional history graphs and a chart for each CPU core or thread. Readings replaces this widget.

- **Default size:** 240×102

| key | type | default | options / range | description |
| --- | --- | --- | --- | --- |
| `cpu` | select | "total" | `total`, `per core`, `per thread` | Add a chart for each physical core, or for each thread. They are the same on CPUs with one thread per core. |
| `graphs` | toggle | false |  | Show recent history beside each reading instead of a bar. |
| `showSwap` | toggle | false |  | Show swap use. |
| `showGpu` | toggle | true |  | Show GPU load. |
| `showVram` | toggle | false |  | Show graphics memory use. |
| `smooth` | toggle | false |  | Scroll charts smoothly between samples; respects reduced motion. |
| `seconds` | number | 30 | min 5, step 5 | Seconds of history to show. |
| `cols` | number | 8 | min 1 | How many core charts to put side by side. |
