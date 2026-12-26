# Changelog

Notable changes per release. Older releases are described by their auto-generated notes on the
[GitHub releases page](https://github.com/gyng/widgetsack/releases).

## 0.0.87

**New: Vector display, your computer's readings in glowing lines on black glass.**

### Added

- **Vector display** has four screens: a radar of the busiest apps, a scope loop shaped by CPU and GPU load, a terrain
  of load on every CPU thread, and a turbine with a blade for each. They also show memory, network and disk activity.
- Choose how long the light lingers, the phosphor's color, drawn or pixel lettering, and glass or a clear background.
- A sensor with the busiest apps, `proc.list`, for your own widgets.
- **See changes**, beside Revert in Studio, lists what you changed.

### Changed

- Studio says that your changes are saved as you make them. There is a Save button only if that did not work.
- Studio opens large enough for the list of widgets to have its own column. A size you chose stays.
- In a wide Studio window, a widget's details and the widgets to add are beside the list, not across the screen.
- Revert lists what you would lose, in Studio's own dialog.
- The Add button above the list of widgets ends where the list does.

### Fixed

- After Revert, Studio could still say that there are changes to save.

## 0.0.86

**widgetsack does less work in the background, most of all when Studio is open but not in view.**

### Changed

- Smooth graphs draw each step once and together, and rest while they can't be seen. With two of them on the desktop,
  the screen is updated about a third less often.
- Studio stops drawing the monitor while a full page, such as Settings, lies over it, and no longer asks for sensor
  readings while it is minimized.
- Widgets that show only under a condition no longer make the desktop render again with every reading.

### Fixed

- widgetsack forgets the original size of snapped windows once they are closed.

## 0.0.85

**AI widgets work with current Claude models again, and widgets that need setting up take you there.**

### Added

- A widget that isn't set up yet shows a link, such as **Choose apps** or **Set up an AI provider**. On the desktop it
  opens Studio at the right settings.
- Copy buttons on the messages of **AI Chat** and on what **Transcribe** wrote.
- The language can be changed in Studio's title bar.

### Changed

- **AI Chat**, **AI Prompt** and **Transcribe** have a calmer, simpler look.
- The default AI models are Claude Sonnet 5.6 and OpenAI's gpt-6-luna and gpt-transcribe, as OpenAI retires the ones
  used before in early 2027. A model you picked yourself stays.
- About 700 corrected translations, and common error messages are translated too.
- Windows shows widgetsack as the publisher instead of "github", and widget windows are no longer called "Tauri App".
  Studio's icon is sharp on scaled displays.

### Fixed

- AI Chat, AI Prompt and the Studio assistant failed with newer Claude models, from Claude Opus 4.7 on.
- Transcribe keeps the last text when a new recording fails.
- The names of the built-in widgets follow the language. So does the menu bar on a Mac.
- "Widgets" no longer breaks in the middle of the word in a small Studio window.

## 0.0.84

**Nine languages, a Stream Deck plugin, layouts that switch by themselves, and four new widgets.**

### Added

- Widgets hide and stop using the computer while a game or video fills their monitor. Widgets that are always on top
  stay, unless you turn on **Hide widgets behind full-screen apps**. Windows only.
- Switch layouts automatically: at a time of day, while an app is open or full screen, with a shortcut, or from the
  tray. Set it up under **Switch layouts** in **Saved and shared**. Your own layout stays as it is.
- **App Launcher** widget: your apps, folders and websites as a row or grid of icons.
- **Lyrics** widget: the words of the song that is playing, in time with the music. It finds them on lrclib.net once
  you turn that on; until then nothing is sent.
- **Stream Deck** plugin: play and seek, change volume and monitor brightness, switch layouts and keep the computer
  awake from your keys and dials. Install it from **Settings → Stream Deck**.
- **Brightness** widget: a slider for a monitor's own brightness. Windows only. An external monitor needs DDC/CI, which
  is a setting in its own menu.
- **Data use** widget and sensors: how much this computer downloaded and uploaded today and this month. Counting starts
  when this version first runs.
- widgetsack speaks German, Spanish, French, Brazilian Portuguese, Russian, Japanese, Korean and Simplified Chinese. It
  follows the system, or choose in **Settings → General → Language**. AI made the translations and no native speaker has
  checked them yet: [corrections are welcome](docs/translating.md).
- Clocks and calendars name days and months in that language, unless you set another **locale** for one.
- On a Mac: the Bluetooth, BPM and Key, Note and Pitch, Level Meter, Spectrum and Recycle Bin (Trash) widgets. Not
  tried on a real Mac yet: please [report](https://github.com/gyng/widgetsack/issues) what doesn't work.

### Fixed

- Now Playing shows the right times, its progress moves on by itself, and seeking lands where you click. The position
  and length sensors are in seconds.
- Widgets and Studio come back by themselves when their browser process or their page stops responding, for example
  after the computer ran out of memory. widgetsack also keeps trying when a window can't be opened again yet. Windows only.
- An old-style Windows title bar no longer shows on the main monitor's widgets after their window was opened again.
- A background effect is no longer turned off for good when the graphics card fails twice in a minute. It rests for
  five minutes and tries again.

## 0.0.83

**Studio's recovery from a crash is more reliable.**

### Fixed

- widgetsack tries again when a crashed Studio window is slow to close or the new one can't be opened.

## 0.0.82

**Studio recovers from a crash by itself.** Its window could stay blank until you restarted widgetsack.

### Fixed

- When Studio's page crashes, it loads again within a few seconds, as the overlay already did.
- Importing a shared widget also warns you when one of its settings can change what a button does.

## 0.0.81

**Widgets for sound, more sensors, and far less work for your PC.** An overlay with smooth graphs and a monitor switch went
from about 45% to 7% of one processor core.

### Added

- **BPM and Key**, **Note and Pitch** and **Level Meter**, for whatever the computer plays. Also as sensors. Windows only.
- **Spectrum** can be mirrored, a line, a ring, a wave or a spectrogram, with peaks, and fills its height at any volume.
- **World Clock**, for several places at once. **Clock** and **Analog Clock** can show another city.
- **Bluetooth Batteries**, and [CPU temperature](docs/sensors.md#cpu-temperature) through LibreHardwareMonitor. Windows only.
- Readings of AMD and Intel GPUs on Windows.
- **Image** can be a slideshow of your wallpapers folder.
- A **Button** opens an app, folder or website, and a headline opens its article.
- **News** and **Agenda** read several feeds and calendars, and **Weather** can show other places.

### Changed

- Smooth graphs draw only when they move, and **Monitor Switch** checks quietly, without a turning spinner.
- The overlay and Studio show sooner.
- **Timer** sounds when it ends, finished tasks clear in one go, and an empty widget says what to set up.
- **MCP:** agents get better suggestions for a wrong name, and hear about unknown sensors and cities.

## 0.0.80

**Starting out is simpler.** The starter sets are rebuilt from common widgets that need no account, each with a picture, and
new installs put widgets **on the desktop**. **Help**, **Themes** and **Saved and shared** are easier to find your way in.

### Added

- **Suggested** widgets at the top of the **Add** list, until you have favourites.
- **MCP** walks you through working with an AI agent, with examples to copy. Agents now start from a few core widgets, and
  know which widget you have selected.
- The version, beside the **widgetsack** title.

### Changed

- **Starter sets:** every set is made of separate widgets in a grid, on both sides of the screen. **Work**, **Gaming**,
  **Home** and **Minimal** are now layouts under **Saved and shared**, not sacks to import.
- **Desktop** is now a set of time, calendar, system readings, disks and network. The large date, core charts and AI quotas
  are in the **Add** list under **Desktop**, with the weekday in English instead of Japanese.
- **Widget layer** is **On desktop** for new installs, so widgets stay when you show the desktop. Yours does not change.
- **Help** starts from the problem and takes you to where you can fix it.
- **Themes** keeps the preview and its settings beside the list when there is room.
- **Rows and columns** shows only when a layout uses them. To start, right-click the empty screen or choose **Flow**.

### Fixed

- Opening a plugin's settings no longer moves the page while they load, and leaves other plugins open.
- Scrolling back to a sensor no longer reads it again.
- Studio has thin scroll bars of its own instead of the Windows ones.

## 0.0.79

Studio draws your **monitors at their real sizes and places**, and can show your **desktop wallpaper** behind the widgets.
You can **export a layout** to a file, and choosing a background or a widget layer now comes with pictures and explanations.

### Added

- **Wallpaper**, at the bottom of Studio, shows each monitor's desktop wallpaper behind its widgets, only in Studio.
- **Export layout**, in **Saved and shared**, writes this monitor's layout to a file in Downloads, with the custom widgets it
  uses. The file includes the widgets' settings, so check it before you share it.

### Changed

- **Background** and **Widget layer** show every choice with a picture and what it does.
- Turning on **Yolo mode** asks in Studio's own dialog, and its description is shorter.
- The **widgetsack** title no longer opens a menu. Sacks are in **Saved and shared**, shortcuts in **Settings**, and the
  developer tools in **Settings → Help**.
- Lists show a tooltip only for a name that is cut off.

### Fixed

- The layout no longer flashes when you go from one page or Settings tab to another.
- With several monitors, Studio drew them all at the same width, so a 4K one looked no larger than the rest and they could
  be out of place.

## 0.0.78

Opening widgetsack from the Start menu or desktop shortcut while it is already running **no longer freezes it**. In Studio,
**adding widgets is simpler**: with nothing selected, the right column shows what you can add. An empty screen also lets
you hand the work to your **AI agent**.

### Added

- **MCP on an empty screen:** under **Add a widget**, a switch lets your AI agent build the layout for you. To connect your
  agent, open **MCP** in Studio's left column.
- Drag the empty space outside the monitor to move the view. Hold **Shift** to select an area from there instead.

### Changed

- **Adding widgets:** the widgets you can add are in the right column whenever nothing is selected, so the list of what is on
  the monitor stays in view. **Add** goes there, and there is no **Done** to press.
- In a wide window, the list of widgets has its own column beside the navigation.
- **Grid** shows a plus where cells meet. They glow around a widget as you drag it, and ripple when it lands.
- The message on an empty screen in Studio is tidier, and fits wide, low screens.

### Fixed

- On Windows, starting widgetsack again while it was running with Studio closed could freeze it for good.
- With several monitors, the message on an empty screen no longer covers the screens beside it when you zoom out.

## 0.0.77

Studio shows **all your screens** side by side, and has an **Inbox** for what needs your approval and what went wrong.
AI usage, sound, Keep awake and your own commands now work as sensors, and you can put widgets in the tray without having
them on your desktop.

There is now a **Mac preview** to download, for Apple silicon.

### Added

- **Mac preview:** a disk image you open and drag into Applications. It isn't signed, so macOS blocks it the first time:
  see [how to open it](docs/getting-started.md#on-a-mac).
- **More sensors** for **Readings**, gauges, formulas and the Mac menu bar:
  - **AI usage:** how much of your Claude or Codex plan you have used, for the session and the week, and when each
    starts again. It is read every 15 minutes, and only while something shows it.
  - **Sound:** volume, muted and the current output.
  - **Keep awake:** whether it is on, and the time left.
  - **Your own:** give **CLI Command**, **Service Health** or **Monitor Switch** a **sensor name**, and its result works
    as a sensor on every monitor.
- **Claude usage on a Mac:** turn on **Settings**, **General**, **Claude usage** to let widgetsack read Claude Code's
  login from the Keychain. It is off to start with, macOS asks you first, and the login is never changed.
- **Add to the tray** in **Settings**, **Tray** (on a Mac, **Menu bar**) puts **Keep awake** or a **Button** there without
  a widget on your desktop.
- **Free, Grid and Flow** can also be switched in desktop edit mode.
- **Inbox** in Studio's left column lists what waits for you: Claude usage and usage commands to approve, packages that
  changed, connection problems and new versions. A number shows how many there are, and Studio tells you when something
  new needs your approval. Its **Logs** view has the app's log, which was in **Settings**, **Help**.
- **MCP:** agents can read the Inbox and the log with `studio_inbox`, to find out why something doesn't work. Approving
  what waits there is up to you, unless you turn on **Yolo mode** under **MCP**: then agents can allow commands and
  Claude usage for you.

### Changed

- **All your screens:** Studio shows your monitors side by side, as they stand on your desk. Click one to edit it, or
  choose it from the list above the open screen, which replaces the one in the top line. Drag widgets from one screen to
  another, and use **All screens** to see everything. Unsaved changes to every monitor are kept until you save or revert.
- Zooming and moving around the canvas is smooth.
- The **MCP** page is shorter: one switch, one button to connect your agent, and two options.

### Fixed

- **AI Usage** in the Mac menu bar panel works without the same widget on your desktop.
- Now playing and package readings beside the Mac menu bar icon show their value instead of a dash.
- On a Mac, questions and error messages appear. Before, **Revert**, deleting a layout or theme, and anything else that
  asks first did nothing.
- The tray's own widgets keep working when the main monitor has none.
- Undoing a theme change, right after making it, reaches your desktop too. **Keep mine** and **Save** no longer replace
  what another window changed on a monitor you didn't touch.
- **Sensors** says why one has no value, such as an expired login, instead of a dash. Pages keep their title while they
  load, and widgets say what they are waiting for or what went wrong.
- Long names in **Add** take a second line instead of being cut off, and going back to its search selects the last one.

## 0.0.76

Choose how your widgets are arranged: **Free**, **Grid** or **Flow**, with one switch at the bottom of Studio. Studio is
also quicker to use, with copy and paste, a search that understands everyday words, and weather locations by name.
Your saved layouts stay as they are until you switch their mode.

### Added

- **Free, Grid and Flow:** choose how a monitor is arranged, at the bottom of Studio. In Grid, widgets keep to cells:
  drag one and the others move aside, drop it on one of the same size to swap them, or resize it by whole cells. Flow
  lines widgets up in columns. You can switch at any time, and new layouts start in Grid.
- **Copy, cut and paste** widgets with the usual keys or the right-click menu. Copies go to the closest free place.
- Studio tells you when a new version is out, with a link to download it. It asks GitHub every 6 hours; turn that off under
  **Settings**. If you turned the check off before, it stays off.
- **Keep awake** can have its own icon in the tray, or in the Mac menu bar: a cup that you click to turn it on or off.
  Turn on **Its own tray icon** in the widget's settings. You can upload your own pictures for on and off, or have an
  AI agent draw them. Windows may keep new icons behind the **^** arrow.
- **Settings** lists what is in the tray or menu bar now, and which widget it comes from: **Tray** on Windows,
  **Menu bar** on a Mac. Each icon and menu item there has a switch to hide it.
- **Weather** finds your location by name, so you don't need coordinates. Widgets that need setting up have a
  button for it in their settings.
- AI agents can place widgets in words, such as "top right" or below another one, duplicate them, save them to
  My widgets, change the background, and list, load or save layouts. They are told when widgets overlap.

### Changed

- The **Add** search finds widgets by everyday words, such as *music*, *photo* or *ram*.
- The **Add** list is shorter: widgets few people need, such as **Clock (JP weekday)** and **Custom HTML**, moved to a new
  **Extras** group. Search still finds them.
- **MCP** has its own page and an on/off switch, above **Settings** at the bottom of the left column.
- **Settings** is split into short pages, such as **General**, **Shortcuts** and **Help**. **One theme for all monitors** moved to
  **Themes**, and **Clear this monitor** to **Layout**, in the right column while nothing is selected.
- The sensor list shows plain names and current values, grouped by subject.
- New widgets keep the margin and gap your other widgets have, and never land under another one while there is room.
- The right-click menu has the same actions as **More**. **Float** is now **Place freely**, **Snap into layout** is
  **Move into main column**, and **Focus** is **Zoom to selection**.
- **Network speed**, its one-line style and **Clock (JP weekday)** in the Add list have the current look. The ones you
  already have don't change.

### Fixed

- A gauge kept the label "CPU" after you picked another sensor.
- Typing part of a sensor's name and pressing Enter picks the first match, instead of a sensor that doesn't exist.
- A **Web Frame** without a valid address no longer blocks clicks on the desktop behind it.
- Clearing a monitor keeps its background and its layout mode.
- On a Mac, the shortcut list names **Ctrl+Tab** for the next section, instead of the keys that switch apps.
- Dragging a widget back to where it was no longer adds a step to undo.

## 0.0.75

Widgetsack has a new look and a simpler Studio. New installs start from a ready-made set of widgets, and
**Readings** shows any mix of sensors in one widget. Arranging is easier: widgets keep even gaps, drop side by
side, and a group opens with a double-click. AI agents connected over MCP can now build and set up everything.
Your saved layouts and settings carry over.

If you never picked a theme, your widgets take on the new default look. Choose **Themes**, **Original** to go back.

### Added

- A welcome for new installs: pick a set of widgets, see it on your desktop straight away, then save it.
- **Keep awake**: a widget that stops the computer from falling asleep, until you turn it off or for a set
  time. The same switch is in the tray menu, and on a Mac in the menu bar panel and the icon's right-click
  menu, where the cat is filled in while it is on.
- Widgets can add to the tray menu. **Button** has a **Show in the tray menu** setting too.
- **Readings**: a widget made of your own readings. Each one shows any sensor or formula as a number, bar or
  graph, or a chart for every CPU core, with its own label, unit, color and warning limits. Existing
  widgets are unchanged; **Edit readings** on a System monitor turns that one into readings you can change.
- **CPU**, **System monitor**, **Bar** and **Sparkline**, which **Readings** replaces, are in a closed **Legacy** group of the
  **Add** list, with the older templates. Layouts that use them don't change.
- On macOS, **Settings**, **Menu bar** chooses the readings beside the menu bar icon and the widgets in the
  panel under it, and how they look: the icon (or your own image, or none), the text and the panel's theme.
- **Sensor History** picks its sensors from a list instead of typed IDs. Existing ones are unchanged.
- **Desktop**, a built-in set: a large date, readings over core charts, network, AI usage and monitor
  inputs, each a widget of its own. They are ready to add under **Desktop** in the Add list, together or
  one at a time. **Numbers per line** in Readings puts numbers side by side.
- Ten **Minimal** widget styles in Themes: Hairline and Type Only (each in dark and light), Pixel
  Square, Grid, Circle, Triangle and Line, and Teal Hairline, which keeps the original colors.
- **Ungroup** works on floating groups with several parts, and leaves each part where it was. A copy's own
  settings and color overrides are kept. **Unlink** frees a linked copy from its shared widget.
- The **Add** list is grouped by subject, such as **System**, **Network** and **AI**, with templates beside
  the widgets about the same. Groups start closed, and other styles of a widget are under its row, such as an
  analog clock under **Clock**. A small live sample is beside each name. Search finds a group by its name, and a widget that was also a template is
  listed once. The widget guide and MCP use the same groups. **Plugins** separates built-in plugins from packages.
- **Font weight** and **Font width** in Themes, for fonts that have more than one, and for a single widget
  under **Appearance**. Variable fonts installed for one user can now use their whole range.
- **Pixel shape** in Themes, while the font is Geist Pixel: square, circle, grid, triangle or line, or a blend of
  two. For a single widget, it is **pixel shape** under **Appearance**.
- Theme options: change any theme's font, colors, style and text size at the top of **Themes**, without
  CSS. A theme can add options of its own.
- **Vectorscope** themes in green, blue and white: thin lines of light on black, with **Glow** and
  **Persistence** options.
- A **GPU** group in Themes: **Vectorscope GPU** and **Overdrive GPU** draw the widgets with shaders, and
  **Static glass**, **Frosted glass** and **Liquid glass** put a pane of glass over your wallpaper behind
  each widget. All show their plain look when the graphics card can't be used.
- **Glass**, under **Appearance**, puts a pane of glass behind one widget or group, with any theme. On
  macOS 26 and later the desktop shows Apple's own glass, to match the widgets that come with macOS.
- **GPU effects frame rate** and **GPU effects resolution** in Settings limit the power that GPU themes use.
- Write your own GPU effect for a theme: **Add effect** in the theme editor shows it on the canvas as you
  type, with errors at their lines and the time a frame takes. An agent can write one over MCP.
- Agents connected over **MCP** can set up the macOS menu bar, and are told about **Glass**.
- Effects and glass can use your desktop picture, on macOS and Windows. Widgetsack reads the picture file,
  never the screen, and skips folders macOS would ask permission for.
- Agents connected over **MCP** can now do everything needed to build and set up Widgetsack: search widgets,
  templates and sensors, build a whole block in one step, set the readings of a Readings widget, change themes and their options, edit saved
  widgets, switch monitor, take a picture of one widget, undo and save. Studio opens by itself when
  an agent needs it.
- Studio: **Duplicate** (Ctrl+D) copies the selected widgets.

### Changed

- The Work, Gaming, Home and Minimal sets have the new look: no card or colors of their own, so they follow
  your theme. Dashboards you already added don't change.
- History charts name common sensors plainly, such as **CPU** instead of `cpu.total`.
- New **System monitor** widget: CPU, memory, swap, GPU and VRAM, with optional history graphs and a chart
  for each CPU core or thread. The box resizes as you turn things on. The earlier System monitor templates
  are now marked **(legacy)**.
- The **CPU** widget can show one chart per physical core as well as per thread.
- **Now Playing** has an **Album art** setting, and the cover lines up with the title.
- New installs start with the **Starter** widgets: time and date, CPU, memory and GPU, network speed, and
  now playing. They are also under **Saved and shared**, where the earlier set is now **Local desktop
  (legacy)**. Layouts you have saved don't change.
- Arranging: a floating widget keeps the gap its neighbours have. Dropping on the left or right of a widget in a
  column puts the two side by side. Arrow keys also move widgets in columns, rows and grids.
- Double-click a group to edit its parts, in Studio or right on the desktop, without ungrouping it.
- Dragging in Studio shows where a widget will land and says so beside the pointer. Hold Alt to place it
  freely or Shift to share a grid cell, and press Escape to put it back. Widgets, saved widgets and
  templates can be dragged from the list straight into a row, column or grid cell. This replaces the
  **Dropping** options.
- A dragged widget leans with its movement, its neighbours make room, and it settles where you drop it.
  None of this moves when your system is set to reduce motion.
- A widget's settings are shorter. Less common actions are under **More**, a formula opens with **fx**
  beside the setting it replaces, and the sensor shows its current reading. Drag a number's name
  sideways to change it.
- Studio fits the canvas again when a column opens or the window is resized, and names rows, columns and
  cells in its menus the way the list does. Settings uses the Mac's own words on a Mac.
- Studio has a new, simpler look with three columns. The left column lists your widgets, the middle
  shows the canvas or a page, and the right column shows the settings of the selected widget.
- Studio's sections are now at the top of the left column. **My widgets** replaces **Build**, and
  **Saved and shared** replaces **Share** and **Saved**. **Settings** is one page.
- **Add** opens the widget catalog in the left column. Widget settings are one list with sections that
  open in place, instead of tabs.
- **Revert** replaces **Cancel**, beside **Save** at the bottom right. The monitor picker is in
  the top line, beside **MCP**; undo and zoom are in the bottom line.
- Widgets have a new default look, Hairline: thin bars and arcs, sentence-case labels, one text color
  and the Geist font. It applies to any layout with no theme selected. To get the previous look back,
  choose **Themes → Original** (formerly **App**). Layouts with a selected theme keep it, and CSS
  written for a single widget still applies. A few status colors in the other themes changed too, to be easier to read.
- MCP: **studio_apply** has new operations, such as `insert`, `move` and `place`. Agents read the list when they
  connect, but a saved prompt that names the old ones (`addWidget`, `moveWidget`) needs updating.
- The Timer's dial is now a thin ring with the time inside, instead of a drawn kitchen timer. You set
  it the same way.
- Home Assistant tiles say On and Off instead of ON and OFF.
- Select boxes always show an outline and an arrow.
- The theme CSS editor is wider, and a new theme starts from the default look.
- Widgetsack does less in the background: an overlay loads only what it shows, system readings are taken
  and sent only while a widget uses them, and the check for clickable widgets rests when nothing moves.

### Removed

- The Studio Assistant. Connect your own agent through **MCP** instead: it can make the same layout
  edits. The AI Prompt and AI Chat widgets are unchanged.

### Fixed

- Hiding the control under the mouse, with a visibility rule or by scrolling, no longer leaves the whole
  screen's clicks with the overlay.
- A mistake in the **Code** box, such as a container without its children, shows an error instead of
  blanking Studio.
- Home Assistant sliders for lights, fans, covers and volume send one command when you let go, not one for
  every step, and stay where you put them. Number helpers with fine steps get the exact value.
- London stocks show pence (72.50p) instead of pounds.
- Weather's day names move on at midnight.
- Clicking in a CSS box and out again no longer clears Redo.
- Number settings in AI Usage can be cleared and typed normally.
- Filled charts no longer show a slope before their first reading.
- Studio and the menu bar panel reload if macOS ends their web process.
- The warning before importing a sack or package now finds web addresses hidden behind comment marks, widgets
  hidden in a group's settings, and hosts it would keep pinging.
- MQTT: a large retained message (such as Zigbee2MQTT's device list) no longer drops the connection over and
  over, one mistyped topic no longer stops the others, two computers no longer disconnect each other, and a
  broker without a password can replace one that had one.
- Weather, RSS and Agenda try again within seconds when the computer starts or wakes before the network does.
- Only the part of a list that shows takes clicks on the desktop, also after it is scrolled.
- Headlines show curly quotes and dashes instead of codes such as `&#8220;`.
- A mistyped stock symbol no longer delays the corrected one.
- **Top process by disk** shows a true rate from the start.
- Formulas can call a method on a sensor directly, as in `{cpu.total.toFixed(1)}`.
- Putting an earlier `widgets.json` back by hand shows on the desktop.
- Renewing a Claude login for AI Usage is always saved, however slow the connection.
- Floating groups can be selected with the keyboard, and Studio's columns resized with it.
- Changing a theme's text size no longer removes its widget backgrounds and rounded corners.
- The buttons in the theme CSS editor no longer go off-screen when a theme is long.
- Bars in the Disks widget, and counts in Connections, line up from row to row.
- On macOS, the Disks widget leaves out mounted installer images (read-only `.dmg` files).
- The Timer's text is readable with light themes.
- Unplugging one of two same-size monitors no longer moves its saved layout to the other one.
- In Studio, Delete and the arrow keys no longer change a widget hidden behind a page or dialog, and number
  fields accept negative values while you type.
- Air Quality and History text is readable with every theme: their colors are now small dots.
- **Visibility** for a row, column or grid can now be set **By a sensor value**, with sensors listed by name. Choosing it did nothing before.
- Zooming the canvas with a trackpad is gradual, and scrolling sideways no longer zooms out.
- Clicking a divider between widgets, or leaving a condition field as it was, no longer adds an undo step.

## 0.0.74

Widgetsack can bring widgets back after a WebView2 crash. You can also refresh every overlay
from the tray without closing Studio. AI Usage now lets you refresh readings on demand and
shows when a Claude account needs a new sign-in.

### Added

- **Refresh overlays** in the tray menu rebuilds all overlays from the saved layout.
- **Refresh now** in AI Usage provider settings updates widgets across windows. A successful
  **Test / activate** also refreshes them.

### Changed

- AI Usage shows reset times under three days in hours instead of rounding down to days.
- Updated Rust and frontend dependencies, including Tauri, CodeMirror, Vite and Playwright.

### Fixed

- Reload crashed overlay renderers and rebuild overlays after a browser process exit. Recovery
  stops after three attempts to avoid repeated restarts.
- Show **Sign in** for expired Claude logins and pause rejected renewals until the profile
  changes or Widgetsack restarts.

## 0.0.73

Claude rows in the AI Usage widget no longer go stale when a Claude Code profile hasn't been used
for a few hours. Widgetsack now renews an expired Claude login itself, so each account keeps
updating without opening the CLI.

### Fixed

- Refresh an expired Claude Code login with its stored refresh token and save it back to that
  profile, using the CLI's own refresh locks so the two never renew the same login at once.
- Retry the Claude usage request once with a renewed login when it is rejected as unauthorized.

## 0.0.72

The AI Usage widget can track more than one Claude account. Each Claude provider can now read a
specific Claude Code profile, so separate logins appear as separate rows with their own quotas and
history.

### Added

- A **Claude profile** setting for Claude providers: blank reads `~/.claude`, and a name such as
  `1` reads `~/.claude-1`, the directory a `CLAUDE_CONFIG_DIR` launcher uses.

### Changed

- Updated frontend and Rust dependencies, including React 19.3.1, Vite 8.3.5, Tauri 2.12.5 and
  Tokio 1.54.1, and moved the Windows build to Tauri CLI 2.12.4 with a static VC runtime.

### Fixed

- Track observed Claude tokens separately for each profile, so adding a second profile does not
  count that profile's earlier conversations.

## 0.0.71

The new opt-in **On desktop** window layer keeps widgets visible and clickable during Show Desktop
or Win+D. Select it in **Settings → Overlay → Window layer**; the default remains **Below windows**.
Thanks to [Kjell Naessens (@naessenskjell)](https://github.com/naessenskjell) for
[PR #78](https://github.com/gyng/widgetsack/pull/78).

### Added

- **On desktop** overlay placement with Show Desktop detection and restoration below application windows.
- An opt-in native smoke test for Show Desktop visibility and input hit testing on connected monitors.

### Fixed

- Serialize overlay presentation changes so delayed desktop activation cannot overwrite a newer layer.
- Apply queued window placement on the UI thread using current registrations and desktop state.
- Detect the correct sentinel when multiple Widgetsack instances run, and pause polling when no
  windows use the desktop layer.
- Avoid retaining a desktop-layer registration when watcher startup fails.

## 0.0.70

Monitor input buttons stay enabled during background refreshes, so polling no longer interrupts
switching inputs or repeatedly dims the controls.

### Fixed

- Keep validated monitor input controls enabled during automatic and window-focus refreshes.
- Continue disabling controls during initial monitor validation and while an input switch is pending.
- Validate the monitor again when changing targets, including when returning to a previous monitor.

## 0.0.69

AI usage countdowns show 24–47 hours instead of rounding down to one day, and usage checks run a minute
after session or weekly resets. Errors appear as `?` with details on hover. Claude usage estimates
appear reliably again, and monitor input controls retain their last response across restarts and stay
in place while refreshing.

### Fixed

- Show 24–47 hours instead of rounding reset countdowns down to one day.
- Check AI usage a minute after session and weekly resets, with no repeated checks for stale reset
  times and no overlapping requests.
- Show `?` for AI usage errors in compact and detailed views, keeping the full message on hover.
- Keep Claude usage rate and ETA history when reset timestamps vary slightly between refreshes.
- Restore cached monitor inputs, names and display stats while fresh hardware reads are pending.
  Keep inputs disabled with a loading indicator until the refresh completes.
- Pause automatic monitor polling during an input switch so a slow switch keeps its pending highlight.

## 0.0.68

Studio is easier to use, with a shared widget catalog, clearer editing and reusable widget workflows.
This release also adds custom HTML widgets and design presets, and improves desktop meter readability
and stability.

### Added

- Widget design presets with Minimal, Compact and Detailed presentations, surface styles and
  readable densities. Apply them to a widget, group or whole layout.
- Custom HTML widgets with isolated rendering, selected sensor inputs, theme and size updates.
- Shared Layout and Build catalogs with search, persistent favourites and list or preview cards.
- Widget creation from templates, built-in widgets, saved copies or a selection. Blank creation
  is available under Advanced.
- Arrangement previews for rows, stacks, equal spacing and fitting content, with one-step undo.
- Reusable-widget usage across monitors and saved layouts, with independent copies before editing.
- MCP setup for integrations, including Home Assistant and AI providers, and a copyable agent setup prompt.

### Changed

- Edit reusable widgets from Layout with monitor and selection breadcrumbs, Done and Back to layout.
- Organize Studio's right pane into Add, Configure and Assistant tabs. Keep catalog tools sticky and
  sections collapsible, and adapt preview grids to wider panes.
- Separate AI Chat from scheduled AI Prompt widgets. Refine the built-in assistant and Your agent setup.
- Use common design-system typography, controls, tooltips and spacing throughout Studio and its catalogs.
- Refine CPU, network, clock and AI Usage sizing, alignment and spacing. Add configurable sparklines,
  stable network columns, concise rates and smaller provider icons.
- Improve sparkline scrolling and per-core chart stability. Percentage charts keep their 0–100 scale.
- Refresh widget, dashboard, Layout and Build screenshots and their guides.

### Fixed

- Recover saved layouts more reliably after interrupted writes and dev reloads.
- Keep Studio chrome and its status bar stable during pane changes and assistant loading.
- Keep monitor menus inside the window and show matching friendly monitor names.
- Keep narrow calendars within their bounds with wider fallback fonts.
- Fix unreadable Build catalog text, saved-row action overlap and stretched single preview cards.

## 0.0.67

### Changed

- AI Usage uses theme-native 14 px body and 12 px caption text, with narrower rate/ETA columns.
- Compact provider rows use monochrome icons by default. Choose from sixteen bundled provider
  marks, including Claude, Codex, OpenAI and DeepSeek, or switch back to provider names.
- Custom command and OMP rows can select an icon explicitly or detect it from their provider name.

## 0.0.66

### Added

- AI Usage widget for Codex and Claude quotas, token tracking, banked Codex resets, OpenRouter
  credits, OMP and custom JSON commands. The default Compact layout fits two providers in a
  265 × 44 sidebar widget, with Minimal and Detailed presets also available.
- Reorder and rename provider readings, choose Used or Left, and add independent rate/ETA,
  reset countdown and sparkline items. Quotas default to Left and refresh every 15 minutes.

### Fixed

- Share provider requests across windows, respect rate-limit cooldowns, retain the last successful
  readings on errors, and avoid new requests when editing display settings.
- Keep overlay commands limited to saved layouts, pin package downloads and clear removed AI keys.
- Fix per-widget Spectrum device/scale settings, GPU handle cleanup and Windows wallpaper layering.
- Steady Studio interactions, including newly added widget highlighting and early palette clicks.

## 0.0.65

### Added

- Choose the edit-mode shortcut in Studio settings (Ctrl+Alt+E, Win+Alt+E, Ctrl+Shift+F9 or Off).
  Ctrl+Alt is AltGr on many keyboard layouts, so Ctrl+Alt+E can block typing ę or €.
- Show which plugin package capabilities need re-approval after an update.

### Changed

- The primary-monitor overlay is now click-through outside edit mode, like the other overlays, so
  desktop icons and apps behind it can be clicked. Use the rescue shortcut or Diagnostics to recover
  a stuck page.
- Edit mode is shared by every overlay, including ones that appear or reload while editing.
- The studio agent and MCP clients can no longer add command, embedded-page, remote-image or
  service-check widgets, or remote CSS. Add those in the studio yourself.
- Update to Tauri 2.12.

### Fixed

- Keep layouts safe: no writes before the layout has loaded, recover a damaged widgets.json from its
  backup, keep unsaved Inspector edits when switching widgets, keep widgets added while designing a
  custom widget, and stop overlays and the studio overwriting each other's saves.
- Harden shared sacks, packages and AI edits: escaped design tokens and widget ids can no longer
  inject CSS, remote URLs written without slashes are flagged, package updates re-ask for consent,
  and agent-control Home Assistant calls only accept plain service names.
- Home Assistant stops retrying a rejected token (which could ban the PC), and a saved token or
  password is not sent to a changed server address.
- Now-playing priority and ignore lists, package changes and edit mode reach every window.
- Weather, RSS, agenda and stocks show their last values in newly opened windows. Large calendars,
  calendars with a byte-order mark and unknown time zones load, and the agenda no longer flickers.
- Open the studio from the tray even while the primary overlay is starting or has crashed.
- Overlays recover after display changes, a damaged monitor record no longer stops them, and hidden
  conditional widgets no longer block clicks.
- A theme with a missing brace or comment end no longer removes every widget's styling, and
  per-user fonts keep their regular weight.
- The MCP bridge reconnects after an app restart, and enabling browser tools no longer stops other
  windows opening.
- Many smaller fixes to undo, ungroup ids, sticky notes and timers, Home Assistant controls, formulas,
  the spectrum, the AI provider and the Diagnostics panel.

## 0.0.64

### Added

- Control Studio from an external agent through native MCP. Read layouts, apply undoable edits,
  verify widget geometry, and capture Studio screenshots without opening the assistant sidebar.
- Add an MCP settings page with configuration instructions and optional browser access.
  Browser tools are off by default and require an app restart when enabled.
- Ship the Local desktop preset. Discover monitor inputs and CPU cores on the current machine.
- Add smooth chart options to the built-in System monitor and Network widgets.

### Changed

- Replace placeholder emoji with consistent SVG icons. Improve widget preview samples and add
  direct configuration links with visible setup status for Home Assistant and AI Provider.
- Move the monitor picker above the Layout outline. Add searchable model suggestions while
  keeping custom model IDs available in the Studio assistant.
- Require agent layout verification after edits. Support edits inside grouped widgets while
  preserving shared definitions and sibling instances.
- Refresh preset screenshots with matching image sizes and document native MCP setup.

### Fixed

- Include floating widgets in layout verification. Detect missing renders, clipping, invalid sizes,
  and widgets outside the work area. Keep visual review explicit.
- Keep custom model text after selecting a suggestion. Reject stale MCP edits after the layout,
  monitor, or editor target changes.

## 0.0.63

### Changed

- Replace the bundled Pi SDK and Node runtime with a native Rust adapter for installed Pi,
  Codex, and Claude agents. The installer ships no `node_modules` and downloads no agent runtime.
  Agents use their existing login and settings. If none is available, the sidebar explains setup.
- Give the assistant its own sidebar across all Studio sections. Keep the widget palette and
  Inspector visible, preserve chat drafts during navigation, and use compact docks on smaller windows.
- Improve Studio text contrast and weight, style text inputs consistently, and use monospace for
  sensor values. Keep IBM Plex Sans and independent widget theme fonts.
- Add small widget icons to the palette and outline. Enlarge the monitor picker, connect tree
  guides between rows, and balance the margins in widget preview tooltips.
- Show centered plugin indicators with visible status text. Simplify the package empty state and
  package-source field. Rewrite Overlay settings with shorter sentences and clear bullet lists.
- Refresh Studio screenshots and development documentation.

### Fixed

- Remove the old `studio-agent` installation directory, including Node and `node_modules`, during
  upgrade. Preserve layouts, themes, settings, and user-installed agents. The release build tests
  cleanup against isolated installer fixtures before upload.
- Close CLI stdin after sending a prompt so installed agents can finish. Bound output, propagate
  provider errors, and terminate agent process trees when a request stops or times out.
- Keep onboarding hints from covering other Studio sections or the assistant workspace.

## 0.0.62

### Added

- Dashboard widgets for service health, app audio and microphone controls, task checklists,
  sensor history, and command execution, with ready-to-use dashboard presets.
- A studio assistant that can arrange and configure widgets. It uses an installed Pi, Codex,
  or Claude agent when available, with bundled Pi as a fallback. Edits support undo and stay
  in the draft until you save.
- A dial timer: drag the knob to choose up to 60 minutes, then release to start counting down.
- Optional smooth updates for Sparkline and Sensor History charts, with reduced-motion support.

### Changed

- Give the studio a consistent spacing and typography system, with locally bundled IBM Plex
  Sans, clearer headings, and larger controls. Widget themes keep their own font choices.
- Refine agenda, calendar, and audio mixer alignment, labels, and controls. Agenda rows show
  locations and all-day events more clearly.
- Simplify the Gaming preset and improve preset sizing so agenda rows remain fully visible.
- Refresh the README, preset screenshots, widget gallery, and design-system documentation.
- Release builds use Node 24 to package the bundled Pi runtime.

### Fixed

- Prevent clipped agenda rows and misaligned event details in dashboard presets.
- Handle interrupted studio transitions without reporting optional animation failures as errors.
- Cancel studio assistant work when a chat stops or closes, and reject stale layout edits.

## 0.0.61

### Fixed

- Recover desktop overlays after monitor wake and display changes; keep tray-triggered re-fitting responsive.
- Serialize layout saves, preserve unsaved drafts when a write fails, and keep network widgets within their bounds.
- Keep shared integration workers running when individual windows close, and restart them atomically after settings changes.
- Serialize package refreshes and mutations so a delayed enable cannot restore a disabled package.
- Prevent delayed settings loads, saves, and connection tests from overwriting newer edits or showing stale feedback.
- Reject AI-generated layout edits when their original editor, monitor, or layout has changed.
- Release microphone capture on cancellation, early failure, and automatic stop; share recording lifecycle handling between dictation and transcription.
- Prevent older speech requests from interrupting newer playback, and discard pending speech after cancellation.
- Wait for the chat listener before starting streams; cancel active requests on reset or final consumer disposal and ignore late tokens.

### Changed

- Separate editor sessions, domain operations, capability adapters, and gesture cleanup to simplify maintenance.
- Improve overlay recovery diagnostics while bounding diagnostic logging resources.

## 0.0.60

### Changed — studio UX round

- **Building a dashboard works on the first try.** After adding a widget into a container the palette
  keeps targeting that container (a chip shows "Adding into: row ✕"); new widgets land in the first
  free spot instead of stacking at one corner, and flash into view; an empty Text widget shows a
  placeholder while editing; an empty monitor shows a three-step card, and first boot a dismissible
  strip; selecting a container shows its properties first with an "Add into this container" button.
- **Overlay edit mode (Ctrl+Alt+E on the desktop) now matches the studio:** monitor badge, shortcut
  bar, Revert, a correct exit hint, and an alert when a write fails.
- **Undo/labels/forms:** selects show their default ("arc (default)"); colour fields use the colour
  picker; the sensor field commits on blur/Enter as one undo step and warns about unknown ids; widget
  config forms are grouped (Data / Appearance / Behaviour) and every field has help; the Monitor Switch
  volume device is hidden unless the target is system.
- **Keyboard and sizing:** one tab stop per widget, keyboard-navigable Outline with hover-revealed
  actions, larger resize handles and buttons, 12 px base UI text, Ctrl+9 for Settings, align and
  distribute for floating widgets, theme editor guards unsaved edits and traps focus, "Zoom to content".
- **Vocabulary:** custom widget (not def), Background (not backdrop/wallpaper), monitor (not display),
  Save (not save draft), Ungroup (not Unlink), Presets, Shortcuts, "Behind desktop icons" for the
  wallpaper layer, lowercase "widgetsack" everywhere; raw ids and devtools items are behind a new
  Developer mode toggle (Settings → Diagnostics).
- **Failures are visible:** each studio section has its own error boundary; a corrupt widgets.json shows
  a banner with the backup path; sack import reports what merged and export failures are shown; inline
  forms replace browser prompts for export, package install, rename, and presets; launch-at-login
  failures are explained; Home Assistant tiles say "not configured" / "offline" / "entity unavailable";
  Weather says where to set a location; Monitor Switch explains an unsupported monitor.
- README and docs describe the current tray menu and the Ctrl+Alt+E / Ctrl+Alt+Shift+E shortcuts.
- **Also changed, worth knowing after upgrading:** nav rail sections are Layout / Custom / Share /
  Presets (were Layouts / Defs / Sacks / Saved layouts) and Settings tabs are Monitor / Shortcuts;
  the header ⋯ "Export sack…" opens the Share section; the sensor field is hidden for widgets that
  source themselves (clock, calendar, button, cpu, battery, gpu, disks, …); Home Assistant tiles hide
  their controls (not just the value) while offline / unconfigured / unavailable; the Outline's
  per-row move buttons live in a hover "⋯" menu (Alt+Arrow moves rows) and containers collapse; the
  tray items read "Re-fit overlays to monitors" and "Launch at login"; Monitor Switch volume with a
  chosen output that has since been unplugged falls back to the default output (logged).

### Added

- **Monitor Switch: choose which Windows output the system volume applies to.** With `volume target
  = system`, a new `volume device` picker selects the output whose volume a source's `@NN` sets
  (blank = whatever is the default output at the time). The volume command now accepts an optional
  device id.

### Fixed

- **Upgrading from a pre-0.0.53 layout no longer strands a monitor's widgets when the saved window
  state is stale.** The one-shot monitor-key migration used a saved overlay window's geometry as the
  only route for that monitor, so a layout re-keyed to the monitor's *current* GDI name after Windows
  re-numbered displays (while `.window-state.json` still named the old one) was left under its legacy
  key and the monitor came up empty. Both routes now apply; when a file carries a layout under each,
  the geometry-backed key wins. The log's "legacy key mapping" line marks which keys came from
  window geometry.

## 0.0.59

### Changed

- **Monitor Switch: the paired volume now targets a selectable output, and is OFF by default.** A new
  `volume target` setting on the widget chooses what a source's `@NN` volume changes: `off` (default —
  paired volumes are ignored entirely), `system` (the Windows master volume, applied after a successful
  switch, e.g. turn the PC down when the screen goes to a console), or `monitor` (the monitor's own
  speakers over DDC/CI, sent just before the switch). 0.0.58 applied the monitor speaker volume
  unconditionally whenever a source carried one.

## 0.0.58

### Added

- **Monitor Switch: per-source volume.** Each input source can carry an optional monitor speaker
  volume (0–100) that is applied over DDC/CI (VCP 0x62) just before switching to that input, e.g.
  `0x12=NS2@35` in the `sources` spec, or the new volume field beside each source in the studio's
  source editor. The volume is sent first because the monitor may stop answering the PC's cable once
  it has switched to the other device; a rejected volume change never blocks the switch.

## 0.0.57

### Security

- **Imported layouts are scanned and sandboxed.** A shared `.sack` file, a plugin package's templates, or
  an AI-assistant layout operation could carry an unsandboxed interactive iframe, remote tracking images,
  per-widget CSS that escaped its scope, or button macros hiding Home Assistant calls, with no prompt. Every
  import now goes through one consent summary that lists iframes, remote images and backgrounds, button
  macros and CSS threats; iframes from imported trees are forced into the sandbox; CSS that would escape
  its scope wrapper is dropped; the CSS threat scanner sees through comments and escapes; and assistant
  layout operations are validated against each widget's config schema.
- **Prototype pollution closed.** A def parameter whose target walked into `__proto__` could poison the
  whole editor from one shared sack; path walks now refuse those segments everywhere (params, template
  scopes, the formula sandbox scope).
- **Stored API keys can no longer be sent to an arbitrary URL.** The LLM model-list and test-connection
  commands are studio-only and require an explicit key whenever the base URL differs from the saved one
  or certificate checks are disabled; base URLs must be https (http only for localhost).
- **Navigation and CSP hardening.** The top-level webview refuses navigation away from the app; images
  and frames are https-only; `base-uri`, `form-action` and `object-src` are locked; the asset scope is
  narrowed to wallpapers and fonts.
- The calendar feed URL (a bearer secret for private calendars) is stored encrypted and never echoed
  back; feed, calendar and album-art downloads are size-capped; agent control refuses lock unlock/open
  and alarm disarm/arm services; package fetches require the package to be enabled and refuse local and
  internal hosts. The plugin docs now describe the real trust model.

### Fixed

- **Stale "now playing" after the player quits.** A late media update arriving after the session was
  removed resurrected a phantom session that kept the widget alive and pinned the cover art.
- **Spectrum capture kept running** (WASAPI loopback and FFT) after an overlay window was destroyed; it
  also pauses while the window is hidden.
- `np.playing`, `np.status`, `np.position`, `np.progress`, `np.shuffle` and `np.repeat` reflected the
  last track change rather than live play/pause/seek state.
- The AI briefing could silently miss demand-gated sensors (GPU, top processes) on the overlay; the
  Transcribe widget could leave the microphone open if it unmounted mid-permission-prompt.
- Home Assistant state changes are batched (one bridge message per 250 ms) and only forwarded for
  entities a window actually binds, with late binders primed from a cache.
- Self-discovering meters (Disks, CPU cores) drop ids that stopped reporting, so an ejected drive no
  longer shows a stale value forever.
- Sparkline renders to a canvas instead of rewriting SVG points every tick (the pattern behind
  long-running overlay memory growth).
- Clocks, countdowns, timers and calendars share one boundary-aligned timer per window (no seconds
  skipping); the Volume widget polls every 3 s and pauses while hidden.
- **Studio:** rubber-band selection works from any empty point inside the monitor again (it only worked
  from the gutter); undo after a cross-monitor move no longer duplicates the widget on save; theme, token
  and lock changes are undoable; typing and key-repeat nudges coalesce into one undo step; measurement no
  longer rebuilds observers on every drag frame or meter tick; click-through rects refresh when a theme
  reveals controls; a single bad monitor entry no longer replaces the whole layout with the demo (the
  layout is backed up and the affected monitor loads empty); overlay edit mode debounces and serialises
  disk writes; the studio detects external layout changes ("Reload / Keep mine") instead of clobbering
  them; switching monitors can no longer write an empty layout under the new key; the header menu and
  context menus are keyboard-navigable and widgets are selectable from the keyboard; the Save button
  copy now says edits preview live on the overlays.
- Docs: the Clock format help describes the real (moment-style) tokens; Spectrum device/scale are
  documented as app-wide; the generated widget reference now covers plugin widgets too.

## 0.0.56

### Fixed

- **Overlays of a monitor that was switched away, or that became the primary, are now closed.** The
  reconcile pass only walked the monitors it could still see, so an overlay whose monitor vanished was
  relocated by Windows onto another screen (or lingered invisibly holding a renderer), and when the
  primary went away and another monitor took over, that monitor's own overlay stacked on top of the
  primary window. Reconcile is now a set difference: exactly one overlay per connected, non-primary,
  populated monitor. A secondary whose monitor is absent hides itself instead of being relocated.
- **Refits no longer fight each other or reset presentation.** DPI/scale changes go through the same
  single-flight refit as the display poller and the tray trigger; the spawn-side fit (a second
  concurrent fitter that leaked a scale listener per respawn) is gone; and a refit re-applies the
  current presentation, so a topology tick no longer turns an overlay in edit mode click-through or
  strips a windowed-debug window back to borderless.
- **Close-then-recreate of the same overlay within a second** (remove the last widget on a monitor,
  add one back) could leave the overlay missing until the next layout change; overlays are now
  destroyed and waited for, and a "label already exists" spawn error retries the reconcile.
- **Wallpaper layer**: fits un-parent from the desktop for the move (a parented window is positioned
  parent-relative, which put it on the wrong screen on multi-monitor setups), and re-parenting is
  skipped when already parented, so a refit no longer round-trips through the shell on the UI thread.
- **Layout-key migration** matches saved overlay windows by position and size with a small tolerance
  (the DPI-hop inflation), so two same-size monitors are told apart and an inflated save still
  identifies its monitor; overlay geometry is flushed to disk when an overlay closes (not only on a
  clean exit), and the log records which evidence decided each mapping.
- **Empty layout everywhere** no longer boots and tears down a renderer every 30 s: the primary tells
  the backend why it is going down, and the keep-alive retry stretches to 10 minutes.
- Interactive click-through rects are dropped when their window is destroyed (the cursor watcher
  could never idle again), and a duplicated display no longer flips its stable key between
  enumerations.
- **UI-thread stalls removed.** Core Audio calls (volume widget, audio switcher; polled every
  second), the system-font scan (now cached), foreign-window snapping (hung targets are refused),
  client log writes, and the DPAPI-backed config-status reads all ran on the UI thread and could block
  it during a display or audio-device change; they now run on worker threads with timeouts.
- **Layout saves no longer echo through the file watcher**: a save emitted up to three reloads to
  every window and could respawn the primary per save when editing a secondary with the studio closed.
  The app's own writes are recognised and ignored, and external edits are coalesced.
- **MQTT** could deadlock on subscribe with many topics or a retained-discovery burst; subscriptions are
  now queued non-blocking, oversized or non-UTF-8 payloads are dropped, and the topic catalog is bounded.
- **Home Assistant** connections now time out (connect, idle, and a 30 s heartbeat), so a half-open
  socket after sleep or a network change no longer freezes every HA widget for minutes.
- Sensor sampling runs off the async runtime with an overrun guard (no burst of missed ticks after a
  stall), and the MCP state snapshot is written atomically.
- Log writes go through a dedicated thread with a bounded queue (bursts are counted, not blocking), the
  panic hook can no longer deadlock inside the event machinery, and the update check reports GitHub
  rate limiting clearly.

### Added

- **Update notification (opt-in, off by default).** Settings → About → "check for updates
  automatically" makes the app ask GitHub for a newer release shortly after start and every six hours,
  and show it in the tray ("Update available: vX"), as a badge on the studio's Settings entry, and on
  the About tab with an "Open release page" button. Nothing is downloaded or installed automatically,
  and nothing is polled unless you turn it on; the manual "Check for updates" button always works.
- **Diagnostics: logs pane, copy diagnostics, log folder.** The Diagnostics tab shows the app log
  (level and target filters, quick chips for the watchdog, display changes, and overlay refits), a
  "Copy diagnostics" button that composes a report (version, monitors with stable keys, process
  snapshot, and the relevant log lines) for bug reports, the log file path, and an "Open log folder"
  button.
- CI checks that the version in `tauri.conf.json`, `Cargo.toml`, and the release tag agree and that
  the changelog has a section for it; the release build now attaches assets to a draft before the
  release is published (see `docs/dev/development.md`).

## 0.0.55

### Fixed

- **Primary overlay could reveal early with placeholder widgets at boot** (regression in 0.0.54). The
  new drift check ran on the display poller's very first tick, before the primary window's initial
  fit, so it reported the not-yet-fitted boot window as drifted and started a second refit racing
  startup. The first tick now only records the baseline. The poller also no longer stacks ticks
  while the main thread is busy.

## 0.0.54

### Fixed

- **Overlay 8 px off after being spawned across a DPI boundary.** A secondary overlay is created from
  the primary's webview (on the primary monitor) and then moved to its own monitor; when the two
  differ in scale, Windows re-places the window with a suggested rect that assumes the resize frame
  the app hides, leaving it inflated by 8 px on every side (widgets clipped at the top/left). The
  scale-change listener that would have re-fitted it was registered only after the move, so the event
  could be missed and the window stayed off until restart. The listener is now wired before the fit,
  and the display poller also checks each overlay against its monitor every few seconds and refits on
  drift, so no OS re-placement can stick.

## 0.0.53

### Fixed

- **Layouts follow the physical monitor, not its `\\.\DISPLAYn` number.** Windows re-numbers displays
  whenever they re-enumerate (a primary switched to another HDMI input and back, sleep/wake), and layouts
  were keyed on that number, so a whole monitor's widgets could come back on a different screen. Layouts,
  overlay windows and Monitor Switch targets are now keyed on the monitor's stable identity (EDID hardware
  id + connector, the same identity Windows keys its own per-monitor settings on). Existing layouts are
  migrated once on first launch; when the numbers have already been shuffled, the saved overlay window
  sizes are used to put each layout back on the monitor it was designed for.
- **Overlays no longer end up a few pixels off (widgets clipped at a monitor edge) after a display
  change.** Every fit now reads the window geometry back and re-applies it if the OS moved it (a DPI hop
  between monitors, or Windows relocating the window during an input switch), a burst of display changes
  collapses into one refit, and the taskbar inset is refreshed after every refit.
- **Less main-thread work during a display change**, the moment the app hung on 2026-09-18: the overlay
  layer no longer re-parents an already top-level window on every refit, display-name and window
  enumeration run off the UI thread, and the Monitor Switch widget no longer stacks DDC reads while a
  monitor is mid input-switch.
- Monitor Switch: pressing a source button no longer flashes a vertical scrollbar.

### Added

- **Hang diagnostics in the log file** (`widgetsack.log`): a main-thread watchdog logs when the UI thread
  stops answering and for how long, and display-topology changes and every overlay refit are logged
  with timings, so a future hang can be attributed from the log rather than only from Windows Error
  Reporting.
