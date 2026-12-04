# AnmalApp
# TextWeave

Animate text highlights from any website. Paste a link, open it in the built-in
browser window, select the text you want to emphasize, pick an animation style,
and press **Play** — perfect for tutorials, presentations and screen recordings.

Built with [Tauri v2](https://tauri.app) (fully open source, system WebKitGTK
webview — **no bundled Chromium**) and packaged as an **AppImage**.

## Features

- Virtual browser window: paste any link, it opens inside the app
- Select any text on the page with the mouse
- Five animation styles:
  - **Textmarker** — a highlighter sweeps across the text
  - **Cursor marking** — a cursor moves along and marks the text
  - **Underline draw** — an underline strokes itself beneath the text
  - **Box outline** — a rectangle draws itself around the text
  - **Fade in** — the highlight fades in
- Adjustable highlight color, auto-sized animation duration
- `Esc` clears the highlight

## Build (Linux)

System dependencies:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Then:

```sh
npm install
npm run build:appimage
```

The AppImage lands in `src-tauri/target/release/bundle/appimage/`.

During development: `npm run dev`.

## How it works

- `src/` is the landing window (URL input). It calls the Rust command
  `open_url`, which creates a second window ("browser") pointed at your link.
- `src-tauri/src/content.js` is registered as the browser window's
  *initialization script*, so it runs on every page like a content script:
  it injects a shadow-DOM toolbar, tracks the text selection via
  `selectionchange`, and draws the animations on a full-viewport canvas
  aligned to the live `Range` client rects (so it stays correct while
  scrolling).
- `src-tauri/tauri.conf.json` targets the `appimage` bundle.

## Project layout

```
textweave/
├── package.json
├── src/                        # landing window UI
│   ├── index.html
│   ├── main.js
│   └── styles.css
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json         # AppImage bundle config
    ├── capabilities/
    ├── icons/                  # generated PNG icons
    └── src/
        ├── main.rs             # window management + commands
        └── content.js          # injected browser overlay + animations
```