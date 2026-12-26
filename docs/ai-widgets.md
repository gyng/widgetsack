# AI widgets

1. Open **Plugins → AI Provider** and configure your provider.
2. Open **Layout** and select **Add**.
3. Select **AI Prompt** or **AI Chat**.

They are in the **AI** group, with the AI usage widgets. **Transcribe / Translate** is under **Extras**.

| Widget        | Use it for                                                             | Controls                                                                               |
| ------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **AI Prompt** | A saved prompt with live sensor readings; display its latest response. | Prompt, sensor selection, interval/cron/manual schedule, refresh, optional read aloud. |
| **AI Chat**   | An interactive conversation with your provider.                        | Ask, stop, change a question, ask again, copy, start a new chat, custom title.          |

In AI Chat, <kbd>Enter</kbd> sends and <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line. In an empty
field, <kbd>↑</kbd> changes your last question. <kbd>Esc</kbd> cancels the change, or stops a reply. The
chat follows a reply until you scroll up. The last 40 messages are sent along with each question.

AI Prompt was previously called AI Briefing. AI Chat was previously called AI Assistant.
Their saved type IDs (`assistant` and `aichat`) remain unchanged, and existing custom titles
are preserved. AI Chat conversations are shared by chat widgets within the same window.
To have an agent edit layouts and configure integrations, [connect it through MCP](mcp.md).

## Prompt schedules

| Schedule            | Behavior                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `manual` or blank   | Generate only when you select **Generate now**.                                                                                                 |
| `5m`                | Generate shortly after the overlay opens, then every five minutes. Intervals also accept `s`, `h`, and `d`; the minimum interval is 15 seconds. |
| `0 9 * * *`         | Generate during the 09:00 minute in your computer's local time.                                                                                 |
| `*/15 9-17 * * 1-5` | Generate every fifteen minutes during hours 09–17 on weekdays.                                                                                  |

Cron uses five fields: **minute hour day-of-month month weekday**. Numeric lists, ranges,
and steps are supported. Sunday is `0` or `7`. If both day-of-month and weekday are
restricted, either may match, following standard cron behavior.

Automatic runs happen only while the overlay is open. Studio uses manual refresh so editing
does not start paid requests. Cron is checked every 30 seconds, runs at most once per matching
minute, and does not catch up missed runs after the app closes or sleeps. Provider calls from
one prompt widget do not overlap; ticks arriving during a request coalesce into one follow-up.
