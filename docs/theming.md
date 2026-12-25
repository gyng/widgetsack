# Themes

<!-- Generated from the theme catalog and token definitions. -->

Use a theme to change widget colors, fonts, and spacing.

## Select a theme

1. Open **Themes** in Studio.
2. Select a theme from the catalog.

The app applies and saves the selection automatically.

## Edit theme CSS

1. Open **Themes** in Studio.
2. Select **Duplicate** on a built-in theme to create an editable copy. The theme editor opens.
3. Edit the CSS.
4. Select **Save and apply**.

To change one of your own themes, select **Edit** on it under **Your themes**.
Built-in themes are read-only.

To change single colors and fonts without CSS, open **Custom values** on the same page.

## Change a theme without CSS

The options at the top of **Themes** work on any theme:

- **Font** sets the widget font. **Geist Pixel** also has a **Pixel shape**: square, circle, grid, triangle, line, or a blend of two. It keeps small text in Geist.
- **Colors** takes the colors of another theme.
- **Style** changes how bars, dials and buttons are drawn.
- **Text size** scales widget text.

Choose **From theme** to go back to the theme's own look. **Custom** means you set the value yourself
under **Custom values**.

Some themes add their own options. Vectorscope has **Glow** and **Persistence**, which is how long a
reading's last position stays lit. Set it to **Off** for no trail.

## GPU themes

The themes in the **GPU** group use the graphics card, and more battery.

- **Vectorscope GPU** and **Overdrive GPU** draw the widgets themselves as beams of light.
- **Static glass**, **Frosted glass** and **Liquid glass** put a pane of glass over your wallpaper behind
  each widget.
- For glass behind only some widgets, use **Appearance**, **Glass** on the widget or group, with any theme.
  From macOS 26 the desktop shows Apple's own glass there, so it matches the widgets that come with macOS.
  Elsewhere, over a wallpaper set in Widgetsack, and in Studio, Widgetsack draws the glass itself.

Themes marked **Always moving** draw all the time. The glass themes draw only when a widget, the picture or
a setting changes. Vectorscope GPU draws only while a reading or its trail changes.

To use less power, open **Settings**, **GPU effects** and lower **Frame rate** or **Resolution**.
The limits apply to every GPU theme, on every monitor. Overdrive GPU also has **Atmosphere** and **Sparks**.

A glass theme uses the background you set for the monitor, or else your desktop picture. Text turns dark on
a bright picture. Over a video, a web page or no picture, the panes are plain and see-through, and text keeps
the theme's color.

The widgets show their plain look when:

- the widget layer is **Always on top**, because an effect would cover your apps
- the graphics card can't be used
- the effect is too slow at the moment, or lost the graphics card: it tries again by itself. One that keeps
  losing it stays off. **Themes** says so and offers **Try again**

If your system asks for reduced motion, a moving effect stands still.

## Write your own effect

Edit a theme and select **Add effect**, or start from a glass theme with **Duplicate**. An agent connected
over MCP can write one too. See [GPU effects](effects.md).

## Add options to your own theme

Declare each option in a comment in the theme's CSS, and set its default in `:root`:

```css
/*
@setting --my-gap "Spacing" Tight=2px | Normal=4px | Wide=8px
*/
:root {
  --my-gap: 4px;
  --np-gap: var(--my-gap);
}
```

The option appears on the **Themes** page while the theme is selected.

## Use a different theme on each monitor

1. Open **Themes** in Studio, with more than one monitor connected.
2. Turn off **One theme for all monitors**.
3. Select a monitor in the top line.
4. Select its theme.

A theme is a CSS file. It can change widget styles and the Studio interface.
Use widget tokens for widgets. Use Studio tokens for the editor.

## Widget tokens

A token is a named CSS value. Set tokens inside a `:root` rule in the theme editor.
For example:

```css
:root {
  --np-accent: #77c4d3;
  --np-font: 'Bahnschrift', sans-serif;
}
```

Set only the values you want to change. Other tokens keep the defaults below.

| token | default | purpose |
| --- | --- | --- |
| `--np-accent` | `rgb(119, 196, 211)` | Gauge fills, chart lines, and selected states. |
| `--np-fg` | `#ffffff` | Main text and numerals. |
| `--np-muted` | `rgba(255, 255, 255, 0.6)` | Secondary text (units, sub-labels). |
| `--np-label` | `rgb(218, 237, 226)` | Labels above or below a value. |
| `--np-track` | `rgba(255, 255, 255, 0.15)` | The unfilled part of a gauge or bar. |
| `--np-bg` | `rgba(10, 10, 12, 0.6)` | Widget background. |
| `--np-danger` | `#e5484d` | Errors and readings above a threshold. |
| `--np-warn` | `#e2a03f` | Warning state. |
| `--np-success` | `#3fb950` | Normal state. |
| `--np-accent-up` | `#3fb950` | A rising value (market ticker up, positive delta). |
| `--np-accent-down` | `#f85149` | A falling value (market ticker down, negative delta). |
| `--np-font` | `'Bahnschrift', 'Arial Narrow', sans-serif` | Body font family. |
| `--np-font-display` | `'Bahnschrift', 'Arial Narrow', sans-serif` | Display font family (large numerals and headings). |
| `--np-radius` | `2px` | Widget corner radius. |
| `--np-widget-bg` | `transparent` | Optional common widget surface, controlled by design style presets. |
| `--np-glass` | `none` | Glass behind the widget: `regular`, `clear` or `none`. |
| `--np-widget-shadow` | `none` | Common widget inset border and shadow; none in Transparent style. |
| `--np-gap` | `4px` | Default gap between elements inside a widget. |
| `--np-text-caption` | `12px` | Supporting widget text size (labels, units, metadata). |
| `--np-text-body` | `14px` | Compact content-widget body size. |
| `--np-text-heading` | `16px` | Content-widget heading size. |
| `--np-line-caption` | `16px` | Supporting widget text line height. |
| `--np-line-body` | `20px` | Content-widget body line height. |
| `--np-line-heading` | `22px` | Content-widget heading line height. |
| `--np-row-gap` | `8px` | Space between related content-widget rows. |
| `--np-control-size` | `28px` | Minimum target size for compact interactive controls. |
| `--np-touch-target` | `44px` | Minimum size of large touch controls. |

## Studio tokens

Use these tokens to change Studio colors, spacing, and text sizes.
Set them inside the theme's `:root` rule.

RGB tokens contain three channels, such as `--ui-accent-rgb: 119, 196, 211`.
Use them with `rgb()` or `rgba()` in CSS.

| token | purpose |
| --- | --- |
| `--ui-font` | Studio font family. |
| `--ui-font-display` | Studio titles and the wordmark. |
| `--ui-font-mono` | Code, expressions, and identifiers. |
| `--ui-font-weight` | Studio body and control weight (400 by default). |
| `--ui-bg` | Window and panel background. |
| `--ui-surface` | Docked panel backgrounds. |
| `--ui-bar-bg` | Background of bars over the canvas. |
| `--ui-raised` | Inputs, buttons, raised rows. |
| `--ui-scrim` | Menu and dialog backgrounds. |
| `--ui-fg` | Primary Studio text. |
| `--ui-fg-muted` | Secondary Studio text. |
| `--ui-fg-dim` | Dimmed Studio text. |
| `--ui-border` | Borders and dividers. |
| `--ui-border-strong` | Stronger control borders. |
| `--ui-accent-rgb` | Studio accent as three RGB channels. |
| `--ui-accent-fg` | Selected text, icons, and labels. |
| `--ui-selected` | Fill of the selected row. |
| `--ui-danger-rgb` | Destructive accent channels. |
| `--ui-danger-fg` | Destructive text. |
| `--ui-success-rgb` | Success accent channels. |
| `--ui-success-fg` | Success text. |
| `--ui-warn-rgb` | Warning accent channels. |
| `--ui-warn-fg` | Warning text. |
| `--space-1` | Spacing scale: hairline (2px). |
| `--space-2` | Spacing scale: tight (4px). |
| `--space-3` | Spacing scale: default gap (6px). |
| `--space-4` | Spacing scale: section and panel inset (8px). |
| `--space-5` | Spacing scale: large (12px). |
| `--space-6` | Spacing scale: screen edge and panel padding (16px). |
| `--space-7` | Spacing scale: major sections (24px). |
| `--space-8` | Spacing scale: structural separation (32px). |
| `--text-xs` | Type scale: annotations (12px). |
| `--text-sm` | Type scale: labels and hints (12px). |
| `--text-md` | Type scale: Studio body (14px). |
| `--text-lg` | Type scale: section headings (16px). |
| `--text-xl` | Type scale: panel titles (20px). |
| `--line-caption` | Caption line height (16px). |
| `--line-body` | Body line height (20px). |
| `--line-heading` | Heading line height (22px). |
| `--line-title` | Title line height (26px). |
| `--radius-control` | Corner radius for inputs, buttons, and chips (4px). |
| `--radius-panel` | Corner radius for panels, cards, and menus (6px). |
| `--control-h` | Minimum height of inputs and selects (32px). |
| `--disabled-opacity` | Opacity of disabled controls (0.5). |

## Built-in themes

Select a built-in theme from the catalog below.
Built-in themes are read-only. Use **Duplicate** to create a copy you can edit.

- **Minimal** — Hairline, Hairline Light, Type Only, Type Only Light, Pixel Square, Pixel Circle, Pixel Grid, Pixel Triangle, Pixel Line, Teal Hairline
- **Vectorscope** — Vectorscope, Vectorscope Blue, Vectorscope White
- **GPU** — Vectorscope GPU, Overdrive GPU, Static glass, Frosted glass, Liquid glass
- **Classic** — Original, Mono, Amber, Slate, Steel
- **Light** — Paper, Solarized Light, Nord Light, Daylight, Mint Light, Linen
- **Dark** — Nord, Dracula, Gruvbox, Solarized Dark, Tokyo Night, One Dark, Midnight
- **Fun** — Synthwave, Matrix, Bubblegum, Vaporwave, Hacker Green, Sunset, Candy

## Style priority

The CSS cascade combines these style layers. The app loads them in this order.
CSS selector specificity and inheritance also determine which value applies.
For equal selectors and importance, later declarations take priority.

1. Built-in defaults.
2. The selected theme.
3. Global token overrides from **Themes → Custom values**.
4. Styles saved with a custom widget.
5. Token overrides and CSS on individual widgets or groups.

Global token overrides stay active when you change themes.
To remove them, open **Themes → Custom values** and select **Clear overrides**.
The label includes the number of overrides.
Overrides under **Appearance** in the right column apply to the selected widget or group only.

## Widget CSS

Select a widget, then open **Appearance** in the right column to edit its CSS.
Use `&` to target the widget itself. Rules apply only to the selected widget.
For example:

```css
& {
  opacity: 0.8;
}
```

Put `@font-face` and `@keyframes` rules in the theme file.
These rules do not work in individual widget CSS.
The [developer theming guide](dev/theming.md) explains selectors and style assembly.

## Fonts

Enter an installed font in **Themes → Custom values**, or set `font-family` in CSS.
The `--np-font` token controls body text. The `--np-font-display` token controls larger readings and headings.

## Sharing themes

A sack can include widget definitions, theme CSS, and token settings.
Review the import message before you accept a shared theme.
The app scans theme CSS for remote resources and rules that can cover the window.
Only import themes from sources you trust.
