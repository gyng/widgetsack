# Translating widgetsack

widgetsack is written in English and translated into German, Spanish, French, Brazilian Portuguese, Russian, Japanese,
Korean and Simplified Chinese. AI made these translations, and no native speaker has checked them yet, so corrections
are welcome.

## Correct a text

Each language is one file in [client/src/locales](../client/src/locales), with the English on the left:

```json
"Add widget": "Widget hinzufügen",
```

Change the right side and open a pull request, or [open an issue](https://github.com/gyng/widgetsack/issues) that says
what is wrong and where you saw it.

- `{0}` and `{1}` stand for values, such as a name or a number. Keep them, in any order.
- What follows ` ## ` tells which meaning is meant: `Clear ## weather` is a clear sky, `Clear` empties something. Leave it
  out of the right side.
- Where a text counts something, the right side can have a form for each kind of number:
  `{ "one": "{0} Widget", "other": "{0} Widgets" }`. The names are those of
  [CLDR](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html). `{1}` at the end of an
  English word is its plural "s", so leave it out.

## Add a language

1. Add it to `LANGUAGES` in [i18n.ts](../client/src/lib/core/i18n.ts), and to `DATE_LOCALES` in
   [format.ts](../client/src/lib/core/format.ts).
2. Copy one of the files to `client/src/locales/<language>.json` and translate its right side.
3. Run `npx vitest run src/locales` in `client`. It lists what is missing.

## How it works

The source has plain English texts and no marks around them.
[textPlugin.mjs](../client/scripts/textPlugin.mjs) finds them during the build and sends them through the translation. A
new text in the source makes the test above fail until every language has it. For a single word that the finder can't
tell from a value of the program, write `t('Word')` in the source.

Sensor ids, theme names, error details from the system and everything that is meant for AI agents stay English.
