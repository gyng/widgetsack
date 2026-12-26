# Showcase

Everything here comes with Widgetsack or can be pasted into it. The clips were recorded from the real app, with
sample data.

## Liquid glass

<img src="img/showcase/liquid-glass.png" width="900" alt="Widgets on panes of clear glass that bend and tint a dusk wallpaper">

Each widget sits on a pane of glass that blurs, tints and bends your own wallpaper at its edges. It draws only
when something changes.

**Try it:** open **Themes** and select **Liquid glass**. For glass behind one widget, with any theme, select the
widget, then **Appearance**, **Glass**. On macOS 26 and later that is Apple's own glass.

## Overdrive

<img src="img/showcase/overdrive.webp" width="900" alt="An aurora drifts behind the widgets while sparks fly off the dials">

An aurora behind your widgets, and sparks from every reading that moves.

**Try it:** open **Themes** and select **Overdrive GPU**. It moves all the time and uses more power, so there are
limits for GPU effects in **Settings**.

## Vectorscope

<img src="img/showcase/vectorscope.webp" width="900" alt="Dials and graphs drawn as thin glowing green lines that fade slowly">

Dials and graphs drawn as beams of light. Old readings fade slowly, as on an oscilloscope.

**Try it:** open **Themes** and select **Vectorscope GPU**, then change **Glow** and **Persistence** at the top
of the page.

## Vector displays

<img src="https://github.com/user-attachments/assets/d26550d6-fc18-477c-824c-1c824ab15aac" width="900" alt="A radar of busy apps, an oscilloscope loop, a terrain of cpu load and a turbine, drawn in glowing lines on black glass">

Your computer's readings on the screens of an old lab: a radar that finds busy apps, a scope whose loop follows
CPU and GPU load, a terrain of every CPU thread, and a turbine. The light fades like real phosphor.

**Try it:** open **Studio**, select **Add widget** and look for **Vector display**. Its settings change the display, how long
the glow lasts, its color, the lettering and the black glass.

## Fireflies

<img src="img/showcase/fireflies.webp" width="900" alt="Small stars over a dusk landscape and fireflies glowing near the ground, behind the widgets">

Stars in the sky and fireflies near the ground. More of them wake when your CPU is busy.
This one isn't built in: it is 25 lines of shader code in a theme, to show what you can make.

**Try it:**

1. Open **Themes** and select **New from this theme** (or **New theme**).
2. Replace the CSS with [fireflies.css](showcase/fireflies.css).
3. Select **Save and apply**.

Or ask your agent, connected over [MCP](mcp.md), for something of your own:

> Make a theme where soft rain runs down my wallpaper. Keep it slow and quiet, and leave the readings easy to read.

See [GPU effects](effects.md) to write one yourself.

## Made something good?

Export it from **Saved and shared** as a sack and share it, or put it in a [package](dev/plugin-packages.md).
