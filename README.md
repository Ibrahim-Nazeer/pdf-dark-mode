# Dark PDF Viewer (Manifest V3)

A lightweight Chromium/Brave Manifest V3 PDF viewer mirroring the default PDF viewer controls with persistent **Dark Mode** as the sole functional addition. Powered locally by Mozilla's [`pdfjs-dist`](https://github.com/mozilla/pdf.js) (Apache-2.0).

## Why This Exists

The built-in PDF viewer in Google Chrome and Brave renders documents on a bright white canvas with no native dark-page reading mode. Many third-party PDF extensions replace the viewer with heavy toolbars, annotation suites, sidebars, or remote dependencies.

**Dark PDF Viewer** keeps the familiar, distraction-free Chromium/Brave PDF layout and essential controls—and adds persistent Dark Mode while running 100% locally inside the browser.

## Features

- **Familiar, Minimalist Top Toolbar:** Document title, page jump (`N / Total`) with previous/next buttons, zoom in/out/percentage input, `Ctrl + Scroll Wheel` PDF zoom, fit-to-width / fit-to-page toggle, clockwise & counter-clockwise rotation, temporary presentation ink, download, print, and text search.
- **Temporary Presentation Ink (`Alt+Shift+I`):** Draw freehand highlights/circles directly over PDF pages while presenting or teaching; strokes stay anchored to page content during scrolling/zooming and auto-fade in 5 seconds (toggleable directly from the ink bar).
- **Persistent Dark Mode (`Alt+Shift+D`):** Toggle dark pages directly from the toolbar or extension popup; your preference (and last zoom/fit mode) persists across sessions and syncs across open tabs via `chrome.storage.local`.
- **Memory-Conscious Rendering:** Limits rendered page canvas dimensions, evicts off-screen page views, and cleans up idle PDF.js document resources after the viewer tab is hidden.
- **Selectable & Searchable Text:** Full text selection and floating find bar (`Ctrl+F` / `Cmd+F`) with match counter (`current / total`) and un-inverted highlight colors.
- **True Ink Printing & Original Downloads:** Printing renders un-inverted white-page ink (`@media print`), and Download saves the original PDF bytes directly.
- **Edge-Case Handling:** Supports password-protected PDFs, drag-and-drop or local file picking, `Content-Disposition: attachment` download preservation, cookie-authenticated remote PDFs, automatic fallback to the browser viewer when a remote server returns HTTP 403, and a one-click **Open in Browser Default Viewer** fallback for other loading errors.
- **Strict Restraint & Offline Privacy:** Zero remote scripts, zero telemetry, and no annotation suites, sidebars, form editors, or cloud sync.

## How Dark Mode Works

When Dark Mode is enabled, the viewer applies a soft-contrast CSS filter (`invert(0.88) hue-rotate(180deg) contrast(0.95) brightness(0.96)`) specifically to each rendered PDF canvas wrapper rather than the entire page overlay. This avoids harsh pure-black/pure-white glare, preserves approximate color hues for syntax highlighting and links, and keeps text selection highlights and search matches un-inverted.

> **Note:** Because pages are rendered to canvas, raster photos or already-dark slides will also shift in brightness/color. Click the moon button in the toolbar (or press `Alt+Shift+D`) at any time to view original colors.

## Build

```bash
npm install
npm run build
```

This generates the unpacked extension bundle in `dist/`.

## Install in Google Chrome or Brave

1. Open `chrome://extensions` (Google Chrome) or `brave://extensions` (Brave).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `dist/` folder.

## Opening Local `file://` PDFs

Chromium blocks extensions from reading `file://` URLs by default:
1. Open `chrome://extensions` or `brave://extensions`.
2. Click **Details** on **Dark PDF Viewer**.
3. Enable **Allow access to file URLs**.

Alternatively, click the extension toolbar icon and use **Open Local PDF…** (or drag and drop any `.pdf` onto the viewer).

## Shortcuts

- `Alt+Shift+D` — Toggle Dark Mode
- `Alt+Shift+I` — Toggle Temporary Draw (auto-fading presentation ink; `Esc` to exit)
- `Ctrl + Scroll` — Zoom PDF in / out around cursor (without zooming browser UI)
- `Ctrl+F` / `Cmd+F` — Find in document (`Enter` / `Shift+Enter` for next/previous)
- `Ctrl+P` / `Cmd+P` — Print (always renders un-inverted white-page ink)
- `Ctrl+S` / `Cmd+S` — Download original PDF
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` — Zoom in / out / reset

## Project Structure

```text
├── scripts/
│   └── build.mjs                 # Bundles src/, icons, and local pdfjs-dist assets into dist/
├── src/
│   ├── manifest.json             # Manifest V3 config (CSP with 'wasm-unsafe-eval', permissions)
│   ├── background/
│   │   └── service-worker.js     # Inline PDF header detection & fallback bypass tracking
│   ├── content/
│   │   └── detect-pdf.js         # Detects file:// and application/pdf documents at document_start
│   ├── popup/                    # Toolbar popup (Dark Mode switch, local picker, file:// guidance)
│   ├── shared/                   # Pure PDF detection helpers & chrome.storage.local wrapper
│   └── viewer/                   # Chromium-style viewer UI, PDF.js initialization, dark mode & print
└── tests/
    └── extension.test.mjs        # Unit tests for PDF response detection and dist/ bundle checks
```

## Tests

```bash
npm test
```

## Third-Party Notice

PDF parsing, rendering, text selection, and search are powered locally by Mozilla's [`pdfjs-dist`](https://github.com/mozilla/pdf.js), licensed under the **Apache License 2.0** (bundled in `dist/pdfjs/LICENSE`).
