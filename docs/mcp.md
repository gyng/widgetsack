# MCP

Connect an external agent to Studio to build widgets, check layouts, and configure integrations.

## Connect

1. Open Studio.
2. Select **MCP** in the top line. It opens **Settings → Agent connection (MCP)**.
3. Turn on **Enable MCP**.
4. Select **Copy setup prompt**.
5. Paste the prompt into your agent's chat.
6. Keep Widgetsack running and Studio open.

The prompt asks the agent to register the MCP server for you. It includes this app's executable and arguments.
It tells the agent to keep your other MCP settings and to check the connection.
Open **Read the prompt** to see the text before you copy it.

To set up the connection yourself:

1. Turn on **Enable MCP**.
2. Open **Set up by hand**.
3. Select **Copy MCP configuration**.
4. Add the configuration to your agent's MCP server settings.
5. Reconnect the agent.

## Tools

| Tool                | Use                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `studio_read`       | Read the active editor target, layout, widget catalog, sensor IDs, work area, and revision.                                          |
| `studio_apply`      | Apply up to 32 edits against a revision returned by `studio_read`. Each batch is undoable.                                           |
| `studio_verify`     | Measure the rendered layout. Find missing nodes, zero-size boxes, overflow, hidden content, unknown widget types, and render errors. |
| `studio_screenshot` | Return a PNG of the current Studio webview for a vision-capable agent. Restore Studio if minimized.                                  |

| `studio_integrations` | Discover supported integrations, fields and redacted saved settings. |
| `studio_configure_integration` | Patch authorized settings, persist them immediately, and restart the integration worker. |
| `studio_test_integration` | Test a Home Assistant or AI connection without saving. AI tests send a small prompt. |

### Configure integrations

Agents can configure **Home Assistant, AI providers, MQTT, stocks, weather, RSS and agenda** through the same Studio settings commands.

Start with `studio_integrations`. It describes the available fields and which credentials are already configured. Pass only fields to change:

```json
{"integration":"ai-provider","settings":{"provider":"openai","model":"your-model"}}
```

Omitted settings are preserved. API keys, passwords, Home Assistant tokens and private calendar feed URLs are write-only; agents can supply new values but cannot retrieve stored secrets. A blank credential reuses a saved credential only for the same target, subject to the backend's target and TLS checks. Changing servers may require a new credential. URLs returned in status omit user information, query strings and fragments.

Configuration saves immediately and is **outside layout Undo/Save**. Cancelling stops queued work; an already-issued save and its worker restart can finish. Results distinguish a failed save from a successful save whose restart failed. Reconnecting requests a worker restart; use its status telemetry to confirm readiness. Direct connection tests currently cover Home Assistant and AI only. These tools cannot enable MCP, browser debugging or the agent-control server.

Use this workflow:

1. Read the layout with `studio_read`.
2. Apply a batch with `studio_apply`.
3. Check the result with `studio_verify`.
4. Take a screenshot with `studio_screenshot`.
5. Review the screenshot before you accept the design.

Use the returned widget IDs for later edits. Use each revision once.
Read the layout again if the editor changes. Template previews are read-only.

Changes appear immediately. Use **Undo** to reverse a batch. Use **Save** in Studio to keep the result.
Cancel a request in your agent to stop pending work. Cancellation does not undo an applied batch.

Verification checks widget sizes, clipping, and render errors. Review a screenshot to check appearance.
Scrollable content can produce a clipping warning. Check each warning before you change the layout.
The screenshot shows only Studio. It does not include other desktop windows.

## Optional browser access

Browser access is off by default. Layout edits, verification, and Studio screenshots work without it.

1. Open **Settings → Agent connection (MCP) → Browser access**.
2. Turn on **Allow browser tools**.
3. Restart Widgetsack.
4. Copy the **Port address** from the same section.
5. Connect a browser tool or Playwright to this address through CDP.
6. Open `/json/list` to find the Studio target.

Browser tools can inspect the DOM, operate controls, and take screenshots.
The port also exposes overlay webviews. Other programs on this machine can use it.
To close browser access, turn off **Allow browser tools** and restart Widgetsack.

## Troubleshooting

- Keep Studio open while the agent uses layout tools.
- Read the layout again after you change the monitor or editor target.
- Review screenshots yourself if the model cannot read images.

See [MCP implementation](dev/mcp.md) for transport and tool contracts.
