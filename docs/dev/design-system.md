# Widgetsack design system

Use consistent typography, spacing, and alignment in Studio.
Preserve configurable widget fonts, colors, and themes.

## References and direction

Studio is monochrome and built from columns: text, alignment, and hairlines carry the structure.
Use [Fluent 2 typography](https://fluent2.microsoft.design/typography) and
[spacing](https://fluent2.microsoft.design/layout) as the structural reference.

- Studio uses locally bundled [Geist](https://github.com/vercel/geist-font), with system sans-serif fallbacks.
- Panel titles use Geist Pixel Square through `--ui-font-display`.
- Code, expressions, and identifiers use a separate monospace token.
- Widget readings retain Bahnschrift and the existing `--np-font` / `--np-font-display` overrides.
- The default accent is the text color. Show a selected tab with a straight 1px
  underline and a selected row with a flat, square fill. Do not add a leading bar or a rounded accent.
- Reserve color for state. A selected theme can still give Studio its own accent.
- Prefer spacing to boxes. Separate columns and sections with a 1px `--ui-border` line.
- Navigation is a row of text labels in the title bar. Do not add icons to it.

## Typography

Define font size and line height together. Use weight 400 for Studio content and controls, and
600 for section headings. Geist Pixel has one weight, so use it at 400.
All sizes below are CSS pixels before the user's display scaling.

| Role    | Size / line height | Use                                                 |
| ------- | ------------------ | --------------------------------------------------- |
| Caption | 12 / 16            | Helper text, units, timestamps, secondary metadata  |
| Body    | 14 / 20            | Controls, navigation, inspector fields, event names |
| Heading | 16 / 22            | Section and widget headings                         |
| Title   | 20 / 26            | Panel titles and prominent values                   |
| Reading | 24 / 32            | Larger readings where the widget has room           |

Do not use size alone to show importance. Combine placement, spacing, and weight. Avoid reducing
normal content to 10–11px to fit a fixed box. Allow controls to wrap or panels to scroll instead.
Use sentence case for Studio labels. Keep deliberate widget styling configurable.

Use tabular numerals for changing values, times, percentages, and aligned numeric columns. A
monospace font is useful for code and identifiers; it is not the default for every label and button.

## Spacing and controls

Use the existing small spacing steps, with larger steps for hierarchy. Measure gaps between boxes;
check text alignment separately.

| Gap  | Intended use                                       |
| ---- | -------------------------------------------------- |
| 2px  | Optical corrections and small details              |
| 4px  | A label and its supporting detail                  |
| 6px  | Compact icon/text pairs                            |
| 8px  | Related controls and rows                          |
| 12px | Compact panel padding and field groups             |
| 16px | Normal panel padding and separation between groups |
| 24px | Major sections                                     |
| 32px | Large structural separation                        |

Studio's buttons, fields, checkboxes, tabs and list rows are styled once, in
[controls.css](../../client/src/controls.css). Panel stylesheets position controls and never restyle
them; `controls.test.ts` fails if one does, or if a stylesheet uses a token nobody defines.

| Token              | Use                                            |
| ------------------ | ---------------------------------------------- |
| `--control-h`      | 32px: buttons, fields, selects and tabs        |
| `--control-h-sm`   | 24px: icon buttons and row actions             |
| `--ui-field`       | Field fill                                     |
| `--ui-hover`       | Hovered button or row                          |
| `--ui-selected`    | Selected row, or a toggle that is on           |
| `--ui-control-line`| Outline that must be seen: selects, checkboxes |

Buttons are outlined by default. Toolbar, menu and row buttons are quiet: no outline. A view has at
most one filled, primary action; danger is a text color. Checkbox and
radio glyphs keep their own size; their surrounding label is the click target. Preserve the
existing 44px widget touch-target option.

Selects, native or shared, always show a `--ui-control-line` outline and a chevron. Actions can be plain text;
a control that opens a list must not look like a label.

Use 4px control corners and 6px panel/menu corners. Avoid enclosing every row in a card. Keep the current theme colors and visible keyboard focus.

Studio shell actions use the shared stroke icons, control corners and selected-state colours.
Panel titles use sentence case at 20/26; section headings use 16/22.
Settings uses a compact navigation column. Integration navigation can grow with its pane.
Forms and shortcut rows must wrap inside the available detail column, including beside Assistant.
Keep simple Background, Share and Saved layouts forms within 640px; browsing grids can use the full pane.
Shared setup flows, such as MCP, keep the same tabs, controls and cards wherever they appear.
Layout and Custom catalogs share their List/Previews toggle, primary row buttons and delayed sample-preview tooltip.
Tooltips declare Studio typography and colours explicitly, including outside the Inspector.
Keep full navigation labels readable and reserve the footer row across sections. Replace canvas
hints with section status when the canvas is hidden; navigation must not jump vertically.

## Alignment and widget sizing

- Use a shared grid for repeated rows. Names, values, and actions keep the same columns.
- Give slider readouts and action buttons stable widths. Truncate long names with a full tooltip.
- Put secondary details below the primary label, in that label's column.
- Keep text on a common line-height. Align mixed-size text by its baseline when appropriate.
- Use equal calendar columns for weekday labels and dates. Center the today marker within its cell.
- Size preset slots for complete rows. Show a remaining count or allow scrolling; avoid half a row.

Widget typography has its own semantic `--np-*` defaults. These do not override explicit instance
CSS, theme fonts, or large meter readings. Migrate content widgets to shared defaults gradually;
do not globally replace every meter's font size with the Studio body size.

## Writing

Use [ASD-STE100](https://www.asd-ste100.org/STE_faq.html) as a writing reference for instructions and longer help text.
This is a product style guide, not a claim of full compliance with the controlled dictionary.

- Keep each instruction to one action. Put steps in a numbered list.
- Use short, complete sentences. Aim for at most 20 words in an instruction and 25 words in a description.
- Address the user directly. Prefer active verbs such as select, enter, open, save, and start.
- Use one term for one concept. Match the names of the visible controls.
- Explain the result and the next action. Put related choices in bullets.
- Replace shorthand, slash lists, and dense parenthetical text with complete sentences.
- Use factual headings and task prompts. Avoid promotional slogans and personalized brand phrases.
- Write the README for users. Keep implementation details, development commands, and release history in their own documents.
- Preserve API identifiers, code examples, product names, and legal text where exact words matter.

The sentence-length guidance comes from the [ASD-STE100 writing rules](https://www.asd-ste100.org/assets/files/ASD-STE100_ISSUE9.pdf).

## Implementation rules

The global token definitions live in `client/src/styles.css`. Widget theme defaults live in
`client/src/lib/core/tokens.ts`. Keep the existing `--text-*`, `--space-*`, and `--np-*` hooks usable.
Add semantic roles rather than scattering new font and spacing literals through components.

Bundle the font locally and retain its license. The app must not need a font CDN or a network
connection to render the Studio. Wait for fonts before taking documentation screenshots.
The packaged font license is `licenses/geist.txt`. Declare faces in `client/src/fonts.css` and list them in
`client/src/lib/core/bundledFonts.ts`, so the installed-font loader skips them.

With no theme selected, widgets use `DEFAULT_THEME_CSS` (Hairline) from `builtinThemes.ts`. The meters'
own CSS and `DEFAULT_TOKENS` still hold the older teal look, because user themes and sacks were written
against it; the built-in Original theme shows it as is. Shared rules in `widgetStyles.ts` must weigh no
more than two classes (use `W` with `:where()`), so that a widget's own CSS keeps winning.

The Minimal widget styles (Hairline, Type Only, Pixel, Teal Hairline) are built-in themes. Their tokens are in
`core/builtinThemes.ts` and their rules in `core/widgetStyles.ts`.

## Validation

Review Layout, Inspector, Sensors, Plugins, Themes, Share, Settings, menus, and the assistant at
normal and narrow window widths. Check long labels, light and dark themes, keyboard focus, and
browser zoom. Widget previews must keep their own theme fonts.

Browser tests should prove readable type, usable controls, and real alignment. Avoid snapshots of
all CSS declarations. Run the repository gates and refresh affected documentation screenshots.
