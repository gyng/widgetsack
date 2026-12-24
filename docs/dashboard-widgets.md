# Dashboard widgets

Open **Layout** in Studio. Select **Add** in the left column, then select a widget.
Select the widget on the canvas to change its settings in the right column.
See the [widget reference](widgets.md) for all settings.

## Readings: choose your own values

**Readings** is a list of readings. A reading is one value: what it is, how it looks, and when it warns you.

1. Add **Readings** from the widget catalog.
2. Under **Readings**, choose a sensor in **Add a reading**. The label, unit and display are filled in for you.
3. Select a reading to change it. Select it again to close it.
4. Drag a reading to move it, or use **Up** and **Down**.

| Setting | What it does |
| --- | --- |
| Show as | A number, bar or graph, or a chart for every CPU core or thread. |
| Sensor, or **fx** | What it reads. A [formula](templating.md) can be a number or a bar, but not a graph. |
| Warn at, Alert at | Change the color at these values. Turn on **Warn below** for values that should stay high. |
| Format, Unit | How the value is written. |
| Lowest, Highest | The ends of a bar or graph. |

Under **Appearance**, **Numbers per line** puts numbers that follow each other side by side.

A widget holds up to 24 readings. A reading with nothing to read shows "—" and never warns.

To change what a **System monitor** shows, select it and choose **Edit readings**. It becomes a Readings widget with
the same readings. **Undo** turns it back. Other System monitors stay as they are.

Older versions of Widgetsack cannot show Readings and draw a placeholder instead.

## Status / Alerts

Alerts appear when a numeric sensor reaches a configured threshold.
Missing readings do not trigger alerts.
Enter rules separated by semicolons:

```text
cpu.total|above|90|CPU busy;disk.c.used.pct|above|90|Disk C nearly full
```

Both `above` and `below` include the threshold value.
For an offline alert, add a Ping widget for the host.
Use its `net.ping.<host>.up` sensor with `below|0|Host offline`.

Select **Snooze** to hide an alert for the configured duration.
Snoozes end when the window session ends.

A configured Agenda feed can also provide meeting reminders.
Set **Meeting reminder (minutes)** to zero to disable them.
All-day and past events do not trigger reminders.
Calendar parse warnings remain visible so a missing reminder does not appear as “All clear”.
The overlay shows nothing when there are no alerts or calendar warnings.
Studio shows “All clear”.

## Service Health

Enter an HTTP or HTTPS endpoint in the widget settings.
The widget shows its status and response time.
It can also show certificate expiry when this information is available.

- Failed connections, HTTP errors, and invalid certificates show as down.
- Slow responses and certificates near expiry show a warning.
- Redirects show a warning. The widget does not follow them.
- Plain HTTP has no certificate expiry reading.

## App Audio / Microphone

Use a slider to adjust an application's output volume.
Select its mute button to mute that application.
The microphone button controls the default communications input device.
“Live” means unmuted. It does not mean an application is recording.

If a volume change fails, the slider returns to its last confirmed value.
An application that closes is removed from the list.

## Task Checklist

Enter a task to add it to the list.
Select its checkbox to mark it complete.
Use the remove control to delete it.

Each checklist keeps its own tasks across restarts.
Studio and the overlay share the same list for that widget.
Controls are disabled while you arrange the widget.
The widget shows an error if it cannot save tasks.

## Sensor History

Under **Sensors**, choose up to eight numeric sensors in **Add a sensor**. Each one is a line.
Select a sensor to change, move or remove it.
All lines use the same scale.
Compare sensors with matching units, such as CPU and GPU percentages.

- Set a fixed scale or use automatic scaling.
- Set a threshold to shade values above it.
- Use the legend to read the minimum, average, and maximum values.
- Set history length in samples. One system-sensor sample usually represents one second.

Enable **Smooth charts** to animate chart changes.
This setting changes the display only. It does not change recorded values.
The app disables animation when reduced motion is enabled.

## Dashboard presets

1. Open **Saved and shared**.
2. Under **Sacks**, select a built-in preset to import it.
3. Open **Layout** and select **Add**.
4. Select the dashboard under **My widgets**.
5. Select **Save**.

| Preset  | Contents                                          |
| ------- | ------------------------------------------------- |
| Desktop | Large date, readings with core charts, network, AI usage, and monitor inputs, each a widget of its own |
| Work    | Clock, agenda, checklist, timer, and alerts       |
| Gaming  | Sensor history, GPU, ping, and now playing        |
| Home    | Clock, weather, agenda, service health, and tasks |
| Minimal | Clock, network rate, CPU history, and alerts      |

The Desktop widgets are also in the **Add** list, under **Desktop**: all of them as one widget, or each on its own.
Nothing needs importing first. Monitor inputs is left out on a Mac.

Configure Agenda and Weather in **Plugins**.
Enter your own endpoint for Service Health.
Use **Undo** to reverse an import.
