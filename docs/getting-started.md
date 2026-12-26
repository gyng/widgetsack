# Getting started

## Install

1. Run the [latest installer](https://github.com/gyng/widgetsack/releases/latest).
2. Open **Studio** from the tray icon or the Start menu.
3. Under **Start with**, pick a set. It shows on your desktop straight away. Pick another to compare them.
4. Turn on **Open at login** if you want the widgets there every day.
5. Select **Save and start**, or **Skip** to begin with what is shown.

You can load a set later from **Saved and shared**. Loading a layout replaces the monitor's widgets; **Undo**
goes back. Importing a sack adds its widgets to the **Add** list instead.

### On a Mac

The Mac version is a preview. It needs a Mac with Apple silicon and macOS 14.6 or later. It isn't signed with an
Apple developer certificate, so macOS blocks it the first time you open it.

1. Download the `.dmg` from the [latest release](https://github.com/gyng/widgetsack/releases/latest) and open it.
2. Drag **widgetsack** into **Applications**, then open it from there.
3. macOS says it can't check the app. Select **Done**.
4. Open **System Settings**, **Privacy & Security**, scroll down and select **Open Anyway** beside widgetsack.
5. Open **Studio** from the cat in the menu bar, then carry on from step 3 above.

To update, quit widgetsack and drag the new version over the old one. Your layouts and settings stay. macOS may block
the new version once more, and ask again before widgetsack can use its passwords in the Keychain.

Weather, agenda, Home Assistant and other services need setting up once, under **Plugins**.

## Change your widgets

1. Open **Layout**. With more than one monitor, click the screen you want.
2. Select **Add**, then drag a widget onto the monitor.
3. Drag it to move it. Drag its handles to resize it.
4. Change its settings beside the list.

Changes are saved as you make them. **Revert** goes back to how it was when you opened Studio, or when
you last chose **Keep changes** under **See changes**.

See [Layout and My widgets](studio-workflows.md) for rows, columns, grids and reusable widgets.

## Edit on the desktop

Press **Ctrl+Alt+E** (**Ctrl+Option+W** on a Mac) to turn desktop edit mode on or off, from any app. To change the shortcut or turn it off,
open **Settings** and change **Edit shortcut**. On some keyboard layouts AltGr is the same as Ctrl+Alt, so the default can
block characters such as ę or €.

## Export a layout

Open **Saved and shared** and select **Export** under **This monitor**. The file goes to your Downloads folder, with this monitor's widgets and
the custom widgets they use. It includes their settings, such as web addresses, so check it before you share it. Pictures and
videos of a background are not in it.

To use it on another computer, put it in the `layouts` folder beside widgetsack's `widgets.json`
(`%APPDATA%\io.github.gyng\layouts` on Windows). It is then listed in **Saved and shared**.

To show a saved layout only at times, add it under **Switch layouts** on the same page. It can show at a time of
day, while an app is open or full screen, or when you press a shortcut or choose it under **Layouts** in the tray
menu. If several apply to a monitor, the one you chose yourself shows, then the first in the list. Your own layout
stays as it is: Studio and edit mode always open that one.

## Settings worth knowing

- **Widget layer** puts widgets on the desktop, below windows, above them, or behind the desktop icons.
  **On desktop** keeps them visible and clickable during Show Desktop (Win+D). It is what a new install uses.
- **Hide widgets behind full-screen apps** rests the widgets on a monitor while a game or video fills it. Windows only.
- **Open at login** starts the widgets without opening Studio.
- **Check for updates automatically** asks GitHub for a newer version. Studio tells you when there is one, with a link
  to download it. **Skip** hides that version for good.
- **Plugins**, **Now Playing** sets which player the music widget prefers.

## Update

1. Exit Widgetsack from the tray icon.
2. Run the new installer. Your layouts and settings are kept.

## If something is wrong

| Problem | Try |
| --- | --- |
| Widgets are blank | Right-click the tray icon, then **Refresh overlays**. |
| Widgets are in the wrong place | Right-click the tray icon, then **Re-fit overlays to monitors**. |
| A widget window can't be clicked | Press **Ctrl+Alt+Shift+E** to bring every widget window forward. |
| Something else | Open **Inbox**, **Logs** to read the log, or **Settings**, **Help** to copy details for a [report](https://github.com/gyng/widgetsack/issues). |

If the browser engine behind the widgets crashes, Widgetsack restarts it by itself, up to three times. Two
minutes without trouble, or a manual refresh, resets that count.
