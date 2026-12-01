import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildViewerUrl,
  getDisplayFilename,
  hasPdfPathname,
  isAttachmentDisposition,
  isPdfResponse,
} from "../src/shared/pdf-detection.js";
import { computeStrokeAlpha, INK_FADE_MS, INK_HOLD_MS } from "../src/shared/ink-math.js";
import { computeWheelZoomScale, MAX_ZOOM, MIN_ZOOM } from "../src/shared/zoom-helpers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

test("isPdfResponse detects inline application/pdf GET main_frame responses", () => {
  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "main_frame",
      statusCode: 200,
      url: "https://example.com/report?id=42",
      responseHeaders: [{ name: "Content-Type", value: "application/pdf; charset=utf-8" }],
    }),
    true
  );
});

test("isPdfResponse detects octet-stream responses only when pathname ends in .pdf", () => {
  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "main_frame",
      statusCode: 200,
      url: "https://example.com/files/paper.PDF?token=abc",
      responseHeaders: [{ name: "Content-Type", value: "application/octet-stream" }],
    }),
    true
  );

  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "main_frame",
      statusCode: 200,
      url: "https://example.com/files/archive.zip",
      responseHeaders: [{ name: "Content-Type", value: "application/octet-stream" }],
    }),
    false
  );
});

test("isPdfResponse ignores attachments, POSTs, sub_frames, and errors", () => {
  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "main_frame",
      statusCode: 200,
      url: "https://example.com/doc.pdf",
      responseHeaders: [
        { name: "Content-Type", value: "application/pdf" },
        { name: "Content-Disposition", value: 'attachment; filename="doc.pdf"' },
      ],
    }),
    false
  );

  assert.equal(
    isPdfResponse({
      method: "POST",
      type: "main_frame",
      statusCode: 200,
      url: "https://example.com/doc.pdf",
      responseHeaders: [{ name: "Content-Type", value: "application/pdf" }],
    }),
    false
  );

  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "sub_frame",
      statusCode: 200,
      url: "https://example.com/doc.pdf",
      responseHeaders: [{ name: "Content-Type", value: "application/pdf" }],
    }),
    false
  );

  assert.equal(
    isPdfResponse({
      method: "GET",
      type: "main_frame",
      statusCode: 404,
      url: "https://example.com/doc.pdf",
      responseHeaders: [{ name: "Content-Type", value: "application/pdf" }],
    }),
    false
  );
});

test("helper functions handle disposition, URLs, and display filenames", () => {
  assert.equal(isAttachmentDisposition([{ name: "content-disposition", value: "inline" }]), false);
  assert.equal(isAttachmentDisposition([{ name: "Content-Disposition", value: "attachment" }]), true);
  assert.equal(hasPdfPathname("https://example.com/a/b.pdf#page=2"), true);
  assert.equal(hasPdfPathname("https://example.com/a/b.html"), false);
  assert.equal(
    buildViewerUrl("chrome-extension://abc/viewer/viewer.html", "https://example.com/a b.pdf#page=3"),
    "chrome-extension://abc/viewer/viewer.html?file=https%3A%2F%2Fexample.com%2Fa%20b.pdf%23page%3D3"
  );
  assert.equal(getDisplayFilename("file:///C:/Users/me/My%20Paper.pdf#page=2"), "My Paper.pdf");
});

test("dist bundle contains valid MV3 manifest, icons, and local pdfjs assets", () => {
  const manifestPath = path.join(distDir, "manifest.json");
  assert.equal(fs.existsSync(manifestPath), true, "dist/manifest.json must exist after build");

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.content_security_policy.extension_pages, /'self'/);
  assert.match(manifest.content_security_policy.extension_pages, /'wasm-unsafe-eval'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe-inline|'unsafe-eval'|https?:/);

  const requiredFiles = [
    "background/service-worker.js",
    "content/detect-pdf.js",
    "viewer/viewer.html",
    "viewer/viewer.css",
    "viewer/viewer.js",
    "viewer/pdfjs-init.js",
    "viewer/ink-overlay.js",
    "popup/popup.html",
    "popup/popup.css",
    "popup/popup.js",
    "shared/pdf-detection.js",
    "shared/storage.js",
    "shared/zoom-helpers.js",
    "shared/ink-math.js",
    "pdfjs/LICENSE",
    "pdfjs/build/pdf.mjs",
    "pdfjs/build/pdf.worker.mjs",
    "pdfjs/web/pdf_viewer.mjs",
    "pdfjs/web/pdf_viewer.css",
    "pdfjs/wasm/openjpeg.wasm",
  ];

  for (const relPath of requiredFiles) {
    assert.equal(fs.existsSync(path.join(distDir, relPath)), true, `Missing dist file: ${relPath}`);
  }

  for (const size of [16, 32, 48, 128]) {
    const iconBuf = fs.readFileSync(path.join(distDir, "icons", `icon${size}.png`));
    assert.deepEqual([...iconBuf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  }

  for (const htmlFile of ["viewer/viewer.html", "popup/popup.html"]) {
    const html = fs.readFileSync(path.join(distDir, htmlFile), "utf8");
    assert.doesNotMatch(html, /https?:\/\//i, `${htmlFile} must not reference remote URLs`);
  }
});

test("computeWheelZoomScale zooms PDF smoothly and respects min/max bounds", () => {
  const zoomedIn = computeWheelZoomScale(1.0, -100, 0);
  const zoomedOut = computeWheelZoomScale(1.0, 100, 0);
  assert.ok(zoomedIn > 1.0 && zoomedIn < 1.3);
  assert.ok(zoomedOut < 1.0 && zoomedOut > 0.75);

  assert.equal(computeWheelZoomScale(MAX_ZOOM, -120, 0), MAX_ZOOM);
  assert.equal(computeWheelZoomScale(MIN_ZOOM, 120, 0), MIN_ZOOM);
  assert.equal(computeWheelZoomScale(1.25, 0, 0), 1.25);

  const lineModeZoom = computeWheelZoomScale(1.0, -3, 1);
  assert.ok(lineModeZoom > 1.0);
});

test("computeStrokeAlpha holds opacity during presentation hold and fades to zero", () => {
  assert.equal(INK_HOLD_MS + INK_FADE_MS, 5000);
  assert.equal(computeStrokeAlpha({ endedAt: null }, 5000), 1);
  assert.equal(computeStrokeAlpha({ endedAt: 1000, autoFade: false }, 999_999), 1);
  assert.equal(computeStrokeAlpha({ endedAt: 1000 }, 1000 + INK_HOLD_MS), 1);

  const midFade = computeStrokeAlpha({ endedAt: 1000 }, 1000 + INK_HOLD_MS + INK_FADE_MS / 2);
  assert.ok(midFade > 0 && midFade < 1);

  assert.equal(computeStrokeAlpha({ endedAt: 1000 }, 1000 + INK_HOLD_MS + INK_FADE_MS), 0);
  assert.equal(computeStrokeAlpha({ endedAt: 1000 }, 1000 + INK_HOLD_MS + INK_FADE_MS + 500), 0);
});
