# Compatibility samples

Files written by released versions of Widgetsack. `compatibility.test.tsx` checks that they still load
unchanged and that every widget keeps the class and `data-part` names people's CSS relies on.

- `*.widgets.json`: a layout with every widget type that version had, at its default settings.
- `*.sack.json`: a shared bundle with a reusable widget, a theme and tokens.
- `*.hooks.json`: the class and part names each widget rendered in that version.

Do not edit these to make a test pass. New names are fine; a missing one breaks someone's CSS.
