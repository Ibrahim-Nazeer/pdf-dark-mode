# Dark PDF Viewer (Manifest V3)

A lightweight Chromium/Brave Manifest V3 PDF viewer mirroring the default PDF viewer controls with persistent **Dark Mode** as the sole functional addition. Powered locally by Mozilla's [`pdfjs-dist`](https://github.com/mozilla/pdf.js) (Apache-2.0).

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
- `Ctrl+F` / `Cmd+F` — Find in document (`Enter` / `Shift+Enter` for next/previous)
- `Ctrl+P` / `Cmd+P` — Print (always renders un-inverted white-page ink)
- `Ctrl+S` / `Cmd+S` — Download original PDF
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` — Zoom in / out / reset
