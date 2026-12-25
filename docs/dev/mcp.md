# MCP implementation

The native server exposes Studio tools through authenticated Streamable HTTP.
The installed executable provides a stdio bridge through `--mcp`.
The bridge reads the current endpoint and access token from `mcp/server.json` in the configuration directory.
A `--multi` instance uses its own directory and descriptor.
Do not share the descriptor. It contains credentials.

## Tools and editor state

`widgetsack/src/mcp/tools.json` declares the tools and `mcp/instructions.md` is the guidance every client receives.
Studio runs them:

| File | Holds |
| --- | --- |
| `lib/llm/mcpStudioController.ts` | The request queue: claim, cancel, reply. |
| `lib/llm/studioTools.ts` | The tools, over the `StudioActions` port that `lib/studio/useAgentStudio.ts` provides. |
| `lib/core/studioOps.ts` | The edits: one table of fields per edit, validation and application. |
| `lib/core/studioOutline.ts` | The short form of a layout that `studio_read` returns. |
| `lib/core/studioCatalog.ts` | Search over widgets, templates, sensors and themes. |
| `lib/core/studioTheme.ts` | Theme choices as token edits, and what an agent hears about its effect. |
| `lib/core/effect.ts` | A theme's GPU effect: its place in the CSS, the checks before compiling and the program around it. |
| `lib/studio/inboxActions.ts` | Allowing what waits in the Inbox, for its page and for `studio_allow`. |
| `lib/widgets/shader/tryEffect.ts` | Compiles and times an effect before its theme is saved. |

To add an edit, add it to `OP_FIELDS` and `tools.json`; a test fails while the two differ.

- Answers stay small. `studio_read` leaves out defaults, and the catalog describes a widget only when asked. Add detail behind an argument, not to every answer.
- A mistake returns what was expected and the nearest valid name. Never drop part of a request silently.
- `studio_apply` needs the latest revision and uses it once. Every successful result carries the next one. A batch applies completely or not at all, and is one undo step.
- An effect is saved only after it compiled and drew at full size. Errors carry the line in the agent's own source. `studio_region`, which Rust asks for before a picture, also lays a copy over each GPU layer, because a capture can miss what WebGL drew.
- Inside a batch, `ref` names a new node and `$ref` uses it in later edits.
- Placing a container on the canvas wraps it in a group; its ref then means the group.
- Editing inside a copy of a saved widget gives that copy its own definition. `studio_open` edits the definition for all copies.

## The Inbox and yolo mode

- `studio_allow` works only while MCP and yolo mode are both on. Studio asks the backend each time, and again after a command was tried.
- Agents never allow a package: only the user sees its consent message.
- It answers `running` after 12 seconds, because macOS may be asking the user. `studio_inbox` then shows how it ended.
- What an agent asked for and the outcome are logged as warnings, without the command.
- No tool changes the MCP settings. Keep it that way.

## Studio and screenshots

If Studio is closed, a tool call opens it and waits up to 40 seconds for it to claim the request.
On macOS a screenshot works while other windows cover Studio.

Verification measures layout behavior. It cannot tell whether a design is clear, so agents are told to look at a screenshot.

## Transport and cancellation

The HTTP server binds to `127.0.0.1`.
The stdio bridge does not follow HTTP redirects.
It limits each request line to 256,000 bytes and each response to 32 MiB.
An oversized or malformed line gets a JSON-RPC error, and the bridge reads the next line.
If the app endpoint fails a request, the bridge answers that request ID with error `-32603` and stays running.
The response limit includes PNG screenshot data and JSON metadata.
It checks a per-launch bearer token and rejects browser Origin headers.
Disabling MCP cancels pending requests.
Expired or cancelled requests cannot claim an edit.
Pending requests are removed when their owning task ends or is aborted.

Initialization returns `Mcp-Session-Id`. Include this header on later HTTP requests.
The stdio bridge manages the header and accepts up to four concurrent tool requests.
Send `notifications/cancelled` with the request ID to stop pending work in that session.
Cancellation does not undo an edit that has already applied.
Use a new request ID for each request. String IDs are limited to 256 UTF-8 bytes.
Sessions and cancellation records are bounded. A short cancellation record handles requests that arrive after their cancellation message.
See the [MCP cancellation contract](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/cancellation).

## Browser access

Browser access is optional and requires a restart.
The local CDP endpoint exposes Studio and overlay webviews.
Use `/json/list` to select the intended target.
Other local processes can access this port while it is enabled.

See [the user guide](../mcp.md) for connection steps.

## Integration configuration

`studio_integrations`, `studio_configure_integration` and `studio_test_integration` are handled by `llm/studioIntegrationTools.ts`. Requests use `{integration, settings}`. A whitelist validates fields before invoking the existing Studio-only settings commands. Status responses project declared non-secret fields and sanitize URL credentials. Native save commands retain credential ownership and reject unsafe reuse after target changes.

A shared queue serializes settings operations across clients. It preserves ordering until an issued save and worker restart finish even if the initiating client cancels. Omitted patch fields are read fresh inside the queue. Configuration writes are immediate, separate from editor revisions, layout Save and Undo.
