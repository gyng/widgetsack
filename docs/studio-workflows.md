# Layout and My widgets

**Layout** arranges widgets on your monitors. **My widgets** creates and manages reusable widgets.
Both are in the list at the top of Studio's left column. Both show the same widget catalog and favourites.

## Find your way around

- **Left column:** the list of Studio sections, and the widgets on this monitor or your own widgets. In a wide window they
  are side by side.
- **Middle:** the canvas, or a page such as **Themes** or **Settings**.
- **Right column:** the settings of the selected widget, or the widgets you can add when nothing is selected.
- **Inbox**, near the bottom of the left column: what needs your approval, such as a command an AI Usage widget wants to run,
  and messages about connections and new versions. **Logs** there shows the app's log.
  A notice at the bottom of Studio tells you when something new needs your approval.
- **MCP** and **Settings**, below it. **MCP** [connects your own agent](mcp.md).
- **Top line:** select **widgetsack** to open a small menu.
- **Bottom line:** **Undo**, **Redo**, and zoom controls. Your changes are saved as you make them. **See changes** lists
  them, and **Revert** undoes them all, back to when you opened Studio or last chose **Keep changes** in that list. A
  **Save** button appears only if they could not be saved.

## Find and add a widget

1. Open **Layout**.
2. With more than one monitor, click the one you want, or choose it from the list above the screen.
3. Select **Add**, or click an empty part of the monitor. The widgets you can add show in the right column.
4. Select a widget to add it, or drag it onto the canvas.
5. Its settings show in the right column. Select **Add** again for another.

## Move widgets by dragging

Drag a widget on the canvas. A line or a filled area shows where it will land, and a label beside the pointer names the place.

- **Drop it in a row, column or grid cell** to make it part of that layout. Drop it on empty canvas to let it float.
- **Hold Alt** to place it freely, without snapping or joining a layout. On a Mac, hold Option.
- **Hold Shift** over a grid cell to share that cell with the widget in it.
- **Press Escape** to put it back.

You can also drag rows in the left column, and drag widgets, saved widgets and templates from the list you add from.
To move the view, drag the empty space outside the monitor.

## Change a widget's settings

Select a widget to see its settings in the right column.

- **More** beside the widget's name has the other actions, such as **Duplicate**, **Place freely**, **Reset** and **Remove**. Right-click the widget for most of them.
- **fx** beside a setting uses a [formula](templating.md) for it.
- **Sensor** lists sensors by subject, with their current values. Type a name or a word such as *ram* to find one, or an ID.
- **CLI Command**, **Service Health** and **Monitor Switch** can be sensors for other widgets. Give one a **sensor name**, such as *build*, and save: its result is then `widget.build`, under **Widgets** in the list. A service also has `widget.build.up`, `.ms` and `.cert` (days left), and a command has `.exit`.
- A widget that needs an account or a place has a button for it, such as **Set location**.
- To change a number, type it or drag its name sideways. Hold Shift to change it faster.

Use **Search** to find a widget by name, description or group. A group's name shows everything in it. A small sample of each widget is beside its name; point at the row for a larger one, or select the picture icon (**Previews**) to show them all larger.
Select the new widget on the canvas to change its source, content, position, or appearance in the right column.

Point at a widget and select its star to add it to **Favourites**. For a template or a saved widget, select **More** first.
Favourites appear in Layout and My widgets, and stay after a restart. This does not add the widget to your layout.

The list is grouped by subject: **System**, **Network**, **AI** and so on. Select a group's name to open it. Groups you open stay open. Beside some widgets, **1 more** or **3 more** opens other styles of it, such as an analog clock under **Clock**. **Extras** has the widgets few people need, and **Legacy** the ones that something newer replaces. **Desktop** has ready-made widgets, and a plugin package's templates are in a group with its name.

Rows marked *template* are working starting points. Select a template to add a separate copy. A template with options opens a short form first.
To look at a template without adding it, select **More**, then **Preview**.
Items under **My widgets** add a copy that stays linked to the saved widget.

## Arrange by dragging

In **Free**, a widget is either **floating**, anywhere you like, or in a **column, row or grid**, which places it for you. In
**Flow**, everything is in columns. For **Grid**, see [Choose Free, Grid or Flow](#choose-free-grid-or-flow).
The words beside the pointer say which it will be, and next to what.

- **Floating:** drag a widget near another and it keeps the gap your other widgets have, or 24 px. It also lines up with their edges.
- **In a column or row:** drop above or below a widget to change the order. Drop on its left or right side to put the two side by side.
  Studio makes the row for you, and removes it when one widget is left.
- Hold Alt (Option on a Mac) to place a widget freely, or Shift to share a grid cell. Press Escape to put it back.
- **Copy, cut and paste** with Ctrl+C, Ctrl+X and Ctrl+V (Command on a Mac). A copy goes to the closest free place. Select several widgets to copy them together.
- **Arrow keys** move a floating widget a little, and one in a column, row or grid by one place.

To change one part of a group, such as the clock in **Time and date**, double-click it. The group opens with that part selected.
Select **Done**, or press Escape with nothing selected, to go back. **Undo** then reverses all of it in one step.
Double-clicking a linked copy asks what to edit first, as in [Choose what an edit affects](#choose-what-an-edit-affects).

## Work with several monitors

Studio shows your screens side by side, as they stand on your desk.

- **Click a screen** to edit it, or choose it from the list above the open one. The others dim, and changes to all of
  them count together for **See changes** and **Revert**.
- **Drag a widget onto another screen** to move it there. The widget's menu also has **Move to monitor**.
- **All screens** in the bottom line shows everything. **Fit** goes back to the screen you are editing.
- **Scroll** to zoom. **Hold Space and drag**, or drag with the middle button, to move the view.

## Choose Free, Grid or Flow

The switch at the bottom of Studio sets how the widgets of a monitor are arranged. Those you already have are
converted in one step, which you can undo. A new layout starts in **Grid**; layouts made before there was a switch stay
**Free**.

- **Free:** put widgets anywhere. Switching to Free moves nothing.
- **Grid:** widgets sit in cells and never overlap.
- **Flow:** widgets line up in columns and make room for each other. See [Arrange by dragging](#arrange-by-dragging).

In **Grid**:

- **Move:** drag a widget, and the cells it will take light up. Widgets in the way move aside.
- **Swap:** drop a widget on another one of the same size.
- **Resize:** drag an edge or corner. The widget grows and shrinks by whole cells, and stops at its neighbours.
- **Arrow keys** move the selected widgets by one cell.
- **Position** in the properties shows the column, the row, and how many cells wide and high the widget is.
- **Change the cells:** click an empty spot, then set **Columns** and **Gap** under **Grid**. The rows follow, so cells
  stay close to square.

## Make your own widget

1. Open **My widgets**.
2. Select **New widget**.
3. Choose a starting point.
4. Edit the widget on the canvas and in the right column.
5. Select **Done** above the canvas to return to My widgets.

The starting points are:

- **Start with a template:** select a template to preview it, then select **Clone to edit**.
- **Start with a built-in widget:** select a clock, meter, or control to start from it.
- **Copy from My widgets:** select **More** on a saved widget, then **Duplicate**. The original stays the same.
- **Create blank widget:** start with an empty widget and add meters and containers.

![Editing a clock template in Studio](img/build.png)

To rename a widget, select **More** on its row, then **Rename**.
To put it on a monitor, open **Layout**, select **Add**, and select it under **My widgets**.

You can also make a reusable widget from your layout:

1. Select a widget, a container, or several items in **Layout**.
2. Select **Save to My widgets** in the right column.

Several floating widgets become one panel. Items inside the layout must be in the same container.
One linked copy replaces the original items. One **Undo** reverses the change.

## Choose what an edit affects

The settings of the selected copy affect that copy only.
**Linked copies**, in the right column, holds the shared name, size, CSS, and settings. A change there affects every linked copy.

To edit the widget itself:

1. Select a linked copy in **Layout**.
2. Select **Edit shared widget** in the right column.
3. Review where the widget is used on monitors and in saved layouts.
4. Choose what to edit:
   - **Edit all linked copies** changes the shared widget.
   - **Edit only this placement** makes this copy a separate widget first.
5. Select **Done** to return to where you started, or **Back to layout** to return to the monitor.

To take a group apart, or free a copy, use **More** in the right column, or right-click it:

- **Ungroup** splits a group into its parts, one level at a time. Parts of a floating group stay where they are.
  The settings and color overrides of the copy are kept. The CSS of the group itself is not.
- **Unlink** keeps a linked copy as one group that looks the same. Later changes to the shared widget do not reach it.

When you open a saved widget from **My widgets**, the second choice is **Make a copy**. It creates another saved widget.

If Studio cannot read a layout, it shows **Usage partly unavailable**. The count then includes only the places it could read.
To check again, open **Linked copies** and select **Refresh usage**.

## Arrange with a preview

1. Select several items with Ctrl-click or Shift-click, or hold Shift and drag across them. You can also select one container.
2. Select **More** in the right column, then **Arrange…**.
3. Choose a stack, a row, equal spacing, or **Fit to content**.
4. Compare the **Before** and **After** diagrams.
5. Select **Apply arrangement**.

Nothing changes until you apply the arrangement. One **Undo** reverses it.

Arrange floating widgets together, or choose items in the same container.
**Fit to content** uses the displayed text for widgets such as Clock, and the content size for panels.
It does not change sensors or plugin settings.

## Choose a consistent look

1. Select a widget or group.
2. Open **Appearance** in the right column.
3. Under **Preset**, choose the **Detail**, **Style**, and **Density**.
4. Select **Apply preset**.

**Detail** sets how many labels, charts, and readings show. **Style** sets the surface. **Density** sets the text size, spacing, and control size.
To apply a preset to the whole layout, open **Themes → Custom values**.

A preset on a linked copy affects that copy only. It does not change sources, commands, saved credentials, or the shared widget.
Each widget supports different labels, charts, and readings. Date-only clocks and custom HTML keep their purpose.
Widget CSS can override theme sizes. Presets do not enlarge fixed boxes.
See [Widget design presets](design-presets.md) for the supported styles, densities, and limits.

Changes appear on the desktop immediately and are saved. Select **Undo** to reverse one edit.

## Set up the macOS menu bar

Open **Settings**, then **Menu bar**. Changes are saved and shown at once.

- **Icon**: pick one, **Upload image…** to use your own, or **None** to show only the readings.
- **Beside the icon** holds up to 8 readings, such as CPU, the volume, what plays, or how much of your AI plan is used.
  Clear a label to show the value alone.
  Font, weight, size and the space between readings are below them.
- **In the panel** holds up to 12 widgets. Click the menu bar icon to open the panel.
  It matches macOS, or uses any theme.
- Turn off **Show readings and panel** to keep only the icon, which then opens Studio.
- **Keep awake** in the panel is also in the icon's right-click menu. The cat is filled in while it is on; other icons turn into a cup.
  Turn on **Its own tray icon** in its settings for a separate cup that you click to turn it on or off.
  You can upload your own pictures for on and off, or have an AI agent draw them.
- **Show in the menu bar** lists everything Widgetsack has there, and which widget it comes from.
  Turn off an icon or a right-click menu item to hide it without changing its widget.
- **Reset menu bar** goes back to the defaults.

On Windows, **Settings**, **Tray** has the same list for the tray.

**Add to the tray** (on a Mac, **Add to the menu bar**) puts **Keep awake** or a **Button** there without a widget on
your desktop. Select one in the list to set it up. A button shows once it has an action.
