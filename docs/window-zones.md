# Window zones

A Zone widget defines an area for an application window.
It shows an outline in Studio and stays hidden on the overlay.

## Create a zone

1. Open **Layout** in Studio.
2. Select the monitor for the zone in the top line.
3. Select **Add** in the left column.
4. Select **Zone**.
5. Move and resize it to cover the target area.
6. Select **Save**.

Zones are behind your widgets. They stay where you put them in **Free**, **Grid** and **Flow**, and widgets can go on top.

## Snap a window

1. Hold Shift while you drag an application window over a zone.
2. Release the window when the zone is highlighted.

The window moves and resizes to fill the zone.
Drag a snapped window out of the zone to restore its previous size.

## Arrange windows by rule

Select the zone. Set its application, window class, or title match in the right column.
Select **Arrange windows** from the tray menu to position matching windows.

A non-elevated Widgetsack process cannot move an elevated application window.
Some applications also restrict their window size or do not report standard drag events.
See [Window zone implementation](dev/window-zones.md) for native behavior and verification limits.
