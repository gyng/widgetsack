# Getting started

## Install

1. Run the [latest installer](https://github.com/gyng/widgetsack/releases/latest).
2. Open **Studio** from the tray icon or the Start menu.
3. Under **Start with**, pick a set. It shows on your desktop straight away. Pick another to compare them.
4. Turn on **Open at login** if you want the widgets there every day.
5. Select **Save and start**, or **Skip** to begin with what is shown.

You can load a set later from **Saved and shared**. Loading a layout replaces the monitor's widgets; **Undo**
goes back. Importing a sack adds its widgets to the **Add** list instead.

Weather, agenda, Home Assistant and other services need setting up once, under **Plugins**.

## Change your widgets

1. Open **Layout**. With more than one monitor, click the screen you want.
2. Select **Add**, then drag a widget onto the monitor.
3. Drag it to move it. Drag its handles to resize it.
4. Change its settings in the right column.
5. Select **Save**.

See [Layout and My widgets](studio-workflows.md) for rows, columns, grids and reusable widgets.

## Edit on the desktop

Press **Ctrl+Alt+E** (**Ctrl+Option+W** on a Mac) to turn desktop edit mode on or off, from any app. To change the shortcut or turn it off,
open **Settings** and change **Edit shortcut**. On some keyboard layouts AltGr is the same as Ctrl+Alt, so the default can
block characters such as ę or €.

## Settings worth knowing

- **Widget layer** puts widgets below windows, above them, or behind the desktop icons. **On desktop** keeps
  them visible and clickable during Show Desktop (Win+D).
- **Open at login** starts the widgets without opening Studio.
- **Check for updates automatically** asks GitHub for a newer version. Studio tells you when there is one, with a link
  to download it. **Skip** hides that version for good.
- **Plugins**, **Now Playing** sets which player the music widget prefers.

## Update

1. Save your changes in Studio.
2. Exit Widgetsack from the tray icon.
3. Run the new installer. Your layouts and settings are kept.

## If something is wrong

| Problem | Try |
| --- | --- |
| Widgets are blank | Right-click the tray icon, then **Refresh overlays**. |
| Widgets are in the wrong place | Right-click the tray icon, then **Re-fit overlays to monitors**. |
| A widget window can't be clicked | Press **Ctrl+Alt+Shift+E** to bring every widget window forward. |
| Something else | Open **Inbox**, **Logs** to read the log, or **Settings**, **Help** to copy details for a [report](https://github.com/gyng/widgetsack/issues). |

If the browser engine behind the widgets crashes, Widgetsack restarts it by itself, up to three times. Two
minutes without trouble, or a manual refresh, resets that count.
