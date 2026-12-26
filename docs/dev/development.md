# Development

Widgetsack ships for Windows, and as an unsigned preview for Macs with Apple silicon.
The React client and its tests can also run on other operating systems.
Read [AGENTS.md](../../AGENTS.md) before making changes.

## Setup

Install the Tauri prerequisites for your OS and Rust 1.100 or later.
Use Node 24 with npm, as CI does.
The commands below pin Tauri CLI 2.12.4 to match the release workflow. Older CLIs do not support
the project's `build.windows.staticVCRuntime` setting.
Install client dependencies from `client/`:

```powershell
npm ci
```

Run the application from the repository root:

```powershell
npx --yes @tauri-apps/cli@2.12.4 dev
```

Tauri starts the Vite server on port 1420.
For a browser-only client, run `npm run dev` from `client/`.
Run `cargo run -- --multi` for an isolated second instance.
Its configuration lives in the `multi` subdirectory.

## Required checks

Run these commands from `client/`:

```powershell
npm run check
npm run lint
npm run test:coverage
npm run build
```

Lint uses oxfmt and oxlint and must pass without warnings.
The included unit-test scope requires 100% coverage.
Run `npm run test:e2e` when changing Studio layout or interaction.
Install Playwright Chromium first if it is missing.

After building the client, run these commands from the repository root:

```powershell
cargo fmt --check
cargo test
cargo clippy --all-targets -- -D warnings
```

Both cover the whole workspace. While working on a sensor source, `cargo test -p widgetsack-telemetry`
(or `-p widgetsack-core`) skips Tauri and needs no built client.

Tauri embeds `client/build`, so build the frontend before checking the app itself.
Use `npx --yes @tauri-apps/cli@2.12.4 build` to create an installer.
Finished work goes straight to `main`, and nothing tests it there, so run the checks before you push.
[Test](../../.github/workflows/test.yml) and [Test macOS](../../.github/workflows/test-macos.yml) run when
started by hand and on pull requests. A release needs a passing Test.

## Documentation and screenshots

Run these commands from `client/`:

| Command               | Result                                            |
| --------------------- | ------------------------------------------------- |
| `npm run gen:docs`    | Regenerate widget, template, and theme references |
| `npm run check:docs`  | Check reference freshness                         |
| `npm run gen:shots`   | Update widget screenshots                         |
| `npm run gen:gallery` | Update widget screenshots and references          |
| `npm run gen:readme`  | Update the README's pictures and Studio clip      |
| `npm run gen:films`   | Film the README's reel and the project page's look |
| `npm run audit:ui`    | Photograph and measure the interface              |

The README's pictures and clips come from the real overlay and Studio, with sample data, in a
headless browser. `-- --only=studio` makes only the files whose names start with that. Scenes are in
`client/gallery/scenes.ts`. Clips are animated WebP, written by `scripts/webp.mjs`.

The reel at the top is too large to keep in the repository, so GitHub keeps it as an attachment of
[issue 85](https://github.com/gyng/widgetsack/issues/85). To replace it, run `npm run gen:films` (it needs an
ffmpeg with libx264 and libwebp; on a Mac, `brew install ffmpeg-full` and put
`PATH="$(brew --prefix ffmpeg-full)/bin:$PATH"` before the command), upload the files with
`gh issue edit 85 --attach <file>`, one `--attach` for each (GitHub CLI 2.99 or later), and put the new addresses in `README.md` and `docs/showcase.md`.
If Playwright's own browser isn't installed, set `AUDIT_BROWSER` to a Chromium executable.

Edit generators or registry metadata before regenerating references.
See [Documentation](documentation.md) for writing and review rules.

## UI audit

`npm run audit:ui` photographs Studio, its components, every widget and every built-in widget set in dark
and light themes, and measures each picture. It opens no windows and needs no app. Open
`target/ui-audit/index.html` to filter the pictures, see what was flagged, and compare changed ones with
the last run.

| Option                 | Result                                               |
| ---------------------- | ---------------------------------------------------- |
| `-- --only=sets`       | One group: `studio`, `components`, `widgets`, `sets` |
| `-- --match=gauge`     | Only pictures whose name contains the text           |
| `-- --themes=nord`     | Other built-in themes, by ID                         |
| `-- --strict`          | Fail when anything is flagged                        |

It finds low contrast, cut-off text, missing names and small targets. In sets it also finds overlapping,
off-screen, empty and scrolling widgets. It can't judge spacing or hierarchy, so look at the pictures too.

## Agent maintenance

The installer removes legacy bundled agent resources during upgrades.
After an NSIS build, run `widgetsack/windows/test-agent-cleanup.ps1` against its isolated fixtures.
The release workflow runs this check before upload.

### Native desktop-layer smoke test

On an interactive Windows desktop, run:

```powershell
cargo test native_desktop_smoke -- --ignored --nocapture --test-threads=1
```

This opt-in test briefly sends Win+D and creates a temporary window on each connected monitor.
It checks Show Desktop detection, placement above desktop icons, and native input hit testing,
including a second sentinel with the same window class. It restores the original desktop state
and removes its windows on completion or failure. Avoid using the keyboard while it runs.
It does not replace testing real widget interactions or older Windows shell versions.

## Project page

`site/` is a plain HTML page without a build step: open `site/index.html` to see it. Its looks are copied by
hand from `client/src/lib/core/builtinThemes.ts`. Between releases, run the **Project page** workflow by hand
to publish a change to it.

## Release

The [release workflow](../../.github/workflows/build.yml) starts when a `v*` tag is pushed.
Use a draft release to keep the release private until its installer is available.

Start each version's changelog entry with a short, plain-language summary of the main changes and
their benefit to users. Put it before the Added, Changed and Fixed lists, and include it at the top
of the GitHub release notes too.

1. Set the same version in `widgetsack/tauri.conf.json`, `widgetsack/Cargo.toml`, and `client/package.json`.
2. Refresh lockfiles through their package managers if required.
3. Add the version section to [CHANGELOG.md](../../CHANGELOG.md).
4. Push to `main`, then run Test on it: `gh workflow run test.yml --ref main`. Continue when it passes.
   The release workflow refuses a commit without a passing Test. If the macOS backend changed, run
   `test-macos.yml` the same way.
5. Create a draft release for `v<version>` with the release notes.
6. Tag the checked commit and push that tag.
7. Wait for the release workflow and **Build Mac download** to finish.
8. Check the installer asset, cleanup test, and attestation results.
9. Check that the [Mac download](#mac-download) is attached. If its workflow failed, it can be added later.
10. Publish the draft. This also publishes the [project page](../../site/index.html) with the version, date
   and installer link filled in ([workflow](../../.github/workflows/site.yml)).

The in-app update check sees published releases only.
Do not publish before the installer is attached.

## Mac download

The [Mac workflow](../../.github/workflows/build-macos.yml) builds it when a `v*` tag is pushed, checks that the app
starts, and attaches it to the draft. Run it by hand to try a change to the packing: the disk image is kept with the run.
It is signed for no one: macOS makes people allow it in System Settings.

To build it on your own Mac:

1. From the tagged commit, build the app. The flags keep your own folder names out of it:

   ```bash
   RUSTFLAGS="--remap-path-prefix=$HOME=home" npx --yes @tauri-apps/cli@2.12.4 build --bundles app
   ```

2. In `client/`, pack it. This needs [uv](https://docs.astral.sh/uv):

   ```bash
   npm run mac:dmg -- ../target/release/bundle/macos/widgetsack.app
   ```

3. Open `target/dmg/widgetsack_<version>_aarch64.dmg`, check the window, and start the app from it.

The icon and the window are drawn from [branding/mac](../../branding/mac). Packing draws the window, with the
version on it. After changing the icon, run `npm run gen:mac-art` in `client/`.

## macOS notes

- Saved credentials are encrypted with a key kept in the login Keychain. An unsigned development build
  changes identity on every rebuild, so macOS may ask again whether it can use that key.
- `cargo test` never touches the Keychain. To test the real one, run
  `cargo test keychain_key -- --ignored`. It creates one temporary item and removes it.
- WebKit keeps `localStorage` outside the config folder, so `--multi` does not isolate it.
- **Settings**, **Menu bar** saves `menubar.json` in the config folder. If that file cannot be read, saving
  keeps it as `menubar.json.bak`. Any key a hand-written file leaves out keeps its default.
