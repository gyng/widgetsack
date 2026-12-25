# Widgetsack design system

Use consistent typography, spacing, and alignment in Studio.
Preserve configurable widget fonts, colors, and themes.

## Studio at a glance

Studio is one frame with three columns, built from text and space.

- The top line holds the wordmark and the window buttons. The monitor picker is above the open screen, and beside the title of a page that
  is about one monitor.
- The left column has the navigation, and what is on the monitor or your own widgets: beside it from 1400px wide, else under it. A full page (Themes, Settings…) leaves only the navigation there. Settings lists its pages there. **MCP** and **Settings** keep to the bottom.
- The middle is the canvas, or a full page such as Themes or Settings.
- The right column shows the selected widget's properties. With nothing selected it is the widget catalog, so adding has
  no mode of its own.
- The bottom line holds the canvas controls and the save state.

The stylesheet is [studio.css](../../client/src/lib/studio/studio.css) and the components are in
[kit.tsx](../../client/src/lib/studio/kit.tsx). Build every column and page from the kit.

1. Give each column or page one title. Set every heading in Geist Pixel, in the two sizes below only.
2. Show actions as plain text. Use at most one filled (`primary`) action in a view. The one exception is `Choice`, the solid pill
   over the canvas that switches between Free, Grid and Flow.
3. Do not draw boxes around groups. Separate them with space. Use a line only between two different kinds of thing.
4. Open rare settings in place with `Section`, and do not nest sections. Do not split settings over tabs. `Views` is for a
   page that shows two different things, such as the Inbox and the log.
5. Use a flat fill for the selected row. Do not add a leading bar, a curve or an icon.
6. Give anything that opens a list an outline and a chevron. A select must not look like a label.
7. Use color for state only: selected, dirty, error. A theme can still give Studio its own accent.
8. Prefix every Studio class with `st-`. Studio rules must never reach a widget.

If a panel needs a new look, add it to the kit. Panel stylesheets may only set layout.

Studio uses locally bundled [Geist](https://github.com/vercel/geist-font), with system sans-serif fallbacks.
Code and identifiers use `--ui-font-mono`. Widgets keep their own `--np-font` and theme fonts.

## Typography

Define font size and line height together. Use weight 700 for section headings and
group labels, so they stand out from the settings around them, and 400 everywhere else in Studio.
All sizes below are CSS pixels before the user's display scaling.

| Role    | Size / line height | Use                              |
| ------- | ------------------ | -------------------------------- |
| Caption | 12 / 16            | One-line help under a setting    |
| Body    | 14 / 20            | Everything else in Studio        |
| Heading | 16 / 20            | Sections and group labels        |
| Part    | 18 / 24            | A page part made of sections     |
| Title   | 22 / 28            | The one title of a column or page |

In a long list of names, set the group headings in the quiet color, so they stand apart (see the Add list).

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

| Studio measure | Value                                               |
| -------------- | --------------------------------------------------- |
| Outer margin   | 24px                                                |
| Row and field  | 32px high in columns, 44px on pages                 |
| Corners        | 5px for controls, 8px for menus                     |
| Columns        | 264px left, 336px right; both can be dragged. From 1400px wide, the navigation has 152px of its own beside the list |
| Page forms     | 600px at most; browsing grids can use the full page |

Forms must wrap inside the space they have. Navigation must not move
between sections. Preserve the existing 44px widget touch-target option. Keep keyboard focus visible.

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

## Lists and pages

- A row that stands for a layout has a small picture of it (`LayoutPicture`) and a line of help (`Item`'s `picture` and
  `help`), so nobody has to load one to see what it is.
- Themes shows the list and, beside it from 1100px wide, what can be changed in the chosen theme.
- Nothing may move by itself after a click. What has to load first opens in `OpensWhole`, which waits until everything is
  there. Sections that open leave the others open.
- Scrolling lists keep what they read for a minute (`useSensorRowVisibility`), so scrolling back does not read it again.
- Scroll bars are the Studio's own, thin and without arrows. Widgets keep theirs.
- The core widgets are in `core/catalogGroups.ts`: `CORE_FOR_PEOPLE` is what the Add list suggests, `CORE_FOR_AGENTS` is
  what an agent is told to build from. People pick a finished thing; an agent combines general parts.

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

Review Layout, Add, Properties, My widgets, every page, and menus at
normal and narrow window widths. Check long labels, light and dark themes, keyboard focus, and
browser zoom. Widget previews must keep their own theme fonts.

Browser tests should prove readable type, usable controls, and real alignment. Avoid snapshots of
all CSS declarations. Run the repository gates and refresh affected documentation screenshots.
