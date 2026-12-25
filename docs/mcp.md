# MCP

Let your own AI agent build and set up Widgetsack: widgets, layouts, themes, saved widgets and integrations.

## Connect

1. Open Studio.
2. Select **MCP** at the bottom of the left column.
3. Turn on **Enable MCP**.
4. Select **Copy setup prompt**.
5. Paste the prompt into your agent's chat.
6. Keep Widgetsack running. Studio opens by itself when the agent needs it.

The prompt asks the agent to register the MCP server for you. It includes this app's executable and arguments.
It tells the agent to keep your other MCP settings and to check the connection.

To set up the connection yourself:

1. Turn on **Enable MCP**.
2. Open **Set up by hand**.
3. Select **Copy MCP configuration**.
4. Add the configuration to your agent's MCP server settings.
5. Reconnect the agent.

## Work with your agent

1. **Ask for one thing.** Say what it should show, where, and how it should look.
2. **Watch it appear.** Changes show on the desktop at once. The agent checks its own work with screenshots.
3. **Say what to change.** Select a widget in Studio first and you can call it "this one".
4. **Keep it or go back.** Press **Save**, or **Undo** to reverse one batch at a time.

For a whole new desktop, start from a built-in set and ask for changes to it. For something you will use again, ask the
agent to keep it in **My widgets**.

## What to ask for

Describe the result, not the steps. For example:

- "Put a system panel in the top right: CPU, memory and GPU, with a small clock above it."
- "Switch to a grid with 8 columns, and make the calendar two cells wide."
- "Make everything look like an oscilloscope, with long persistence."
- "Turn this block into a saved widget called Server, and add one for each of my disks."
- "Copy the CPU dial three times below it, for memory, GPU and network."
- "Set up weather for Singapore and show the next three days."
- "Put clear glass behind my clock, to match my Mac's own widgets."
- "Show CPU and memory in the menu bar, and my calendar in its panel."
- "Make a theme where soft leaf shadows fall on my wallpaper."

Changes appear on the desktop at once. Use **Undo** in Studio to reverse them, one batch at a time. They are kept
when you press **Save**, or when you tell the agent to save. Choosing another theme, changing an integration and
changing the menu bar are not part of Undo.

## Tools

| Tool | Use |
| --- | --- |
| `studio_read` | The open layout as a short outline with what you have selected, or one node in full. |
| `studio_catalog` | Search widgets, templates, sensors and themes; read the config of a widget type, or the theming, text format and GPU effect references. |
| `studio_apply` | Add, place, duplicate, configure, style or remove, save something to My widgets, or change the background. Up to 64 edits, applied together or not at all. |
| `studio_screenshot` | A picture of the canvas or of one widget. |
| `studio_verify` | Find missing, collapsed, clipped, hidden, overlapping or failed widgets. |
| `studio_theme` | Choose a theme, change its font, colors, style, size and settings, save a stylesheet as your own theme, or write a [GPU effect](effects.md) for one. |
| `studio_menu_bar` | On macOS, read or change the menu bar's icon, readings, text style and panel. An agent can draw the icon as SVG and give the panel its own theme. |
| `studio_open` | Switch monitor, edit a saved widget, or start a new one. Unsaved changes to each monitor are kept. |
| `studio_layouts` | List, load or save layouts, including the built-in ones. |
| `studio_history` | Undo, redo or save. |
| `studio_inbox` | Read what waits for you in the Inbox, and the app's log. |
| `studio_allow` | Allow something that waits in the Inbox. It works only in [yolo mode](#yolo-mode). |
| `studio_integrations` | List integrations, their fields and saved settings. Secrets are never returned. |
| `studio_configure_integration` | Change integration settings and restart that integration. |
| `studio_test_integration` | Test a Home Assistant or AI connection without saving. AI tests send a small prompt. |

An agent cannot add widgets that run commands, open web pages, load remote images or check services. Add those yourself in Studio;
the agent can then move and style them.

### Configure integrations

Agents can configure **Home Assistant, AI providers, MQTT, stocks, weather, RSS and agenda** through the same Studio settings commands.

Start with `studio_integrations`. It describes the available fields and which credentials are already configured. Pass only fields to change:

```json
{"integration":"ai-provider","settings":{"provider":"openai","model":"your-model"}}
```

Omitted settings are preserved. API keys, passwords, Home Assistant tokens and private calendar feed URLs are write-only; agents can supply new values but cannot retrieve stored secrets. A blank credential reuses a saved credential only for the same target, subject to the backend's target and TLS checks. Changing servers may require a new credential. URLs returned in status omit user information, query strings and fragments.

Configuration saves immediately and is **outside layout Undo/Save**. Cancelling stops queued work; an already-issued save and its worker restart can finish. Results distinguish a failed save from a successful save whose restart failed. Reconnecting requests a worker restart; use its status telemetry to confirm readiness. Direct connection tests currently cover Home Assistant and AI only. These tools cannot enable MCP, browser debugging or the agent-control server.

Cancel a request in your agent to stop pending work. Cancellation does not undo an applied batch.

The screenshot shows only Studio's canvas, never your other windows. Look at it yourself if your agent's model cannot read images.

## Yolo mode

Commands that AI Usage widgets run, and reading your Claude login, wait in the Inbox until you allow them. In yolo mode your
agent can allow them for you. It is off by default. Changed packages always wait for you.

Turn on **MCP → Yolo mode** and confirm.

An allowed command runs on your computer and can do anything you can, so use this only with agents you trust. macOS still asks
you about the Keychain. The log, in **Inbox → Logs**, lists what an agent asked for and how it ended. An agent can't turn yolo mode on with its tools.

## Optional browser access

Browser access is off by default. Layout edits, verification, and Studio screenshots work without it.

1. Turn on **MCP → Allow browser tools**.
2. Restart Widgetsack.
3. Connect a browser tool or Playwright to the address shown under the switch, through CDP.
4. Open `/json/list` to find the Studio target.

Browser tools can inspect the DOM, operate controls, and take screenshots.
The port also exposes overlay webviews. Other programs on this machine can use it.
To close browser access, turn off **Allow browser tools** and restart Widgetsack.

## Troubleshooting

- If a tool reports that Studio did not answer, check that Widgetsack is running and **Enable MCP** is on.
- If an edit reports that the layout changed, you edited at the same time. The agent can read the layout and try again.
- Review screenshots yourself if the model cannot read images.

See [MCP implementation](dev/mcp.md) for transport and tool contracts.
