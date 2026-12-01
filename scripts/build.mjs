import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const srcDir = path.join(rootDir, "src");
const distDir = path.join(rootDir, "dist");
const pdfjsPkgDir = path.join(rootDir, "node_modules", "pdfjs-dist");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(src, dest) {
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function blendPixel(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const alpha = clamp(a);
  const inv = 1 - alpha;
  buf[idx] = Math.round(r * alpha + buf[idx] * inv);
  buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * inv);
  buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * inv);
  buf[idx + 3] = Math.round(clamp(alpha + (buf[idx + 3] / 255) * inv) * 255);
}

function roundedRectDist(x, y, rx, ry, rw, rh, rad) {
  const cx = rx + rw / 2;
  const cy = ry + rh / 2;
  const dx = Math.abs(x - cx) - (rw / 2 - rad);
  const dy = Math.abs(y - cy) - (rh / 2 - rad);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - rad;
}

function renderIconPng(size) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const s = size;
  const aa = 1.25 / s;

  for (let py = 0; py < s; py++) {
    for (let px = 0; px < s; px++) {
      const x = (px + 0.5) / s;
      const y = (py + 0.5) / s;
      const idx = (py * s + px) * 4;

      // Dark neutral rounded tile (#202124)
      const tileD = roundedRectDist(x, y, 0.06, 0.06, 0.88, 0.88, 0.2);
      const tileCov = clamp(0.5 - tileD / aa);
      if (tileCov > 0) {
        blendPixel(buf, idx, 32, 33, 36, tileCov);
      }

      // Subtle inner page (#2c2f36) with folded corner
      const pageD = roundedRectDist(x, y, 0.22, 0.16, 0.56, 0.68, 0.06);
      const inFold = x + y > 1.07 && x > 0.56 && y < 0.39;
      if (!inFold) {
        const pageCov = clamp(0.5 - pageD / aa);
        if (pageCov > 0) {
          blendPixel(buf, idx, 48, 52, 60, pageCov);
        }
      }

      // Folded corner triangle highlight (#8ab4f8)
      if (x >= 0.58 && x <= 0.78 && y >= 0.16 && y <= 0.36) {
        const foldEdge = (x - 0.58) + (y - 0.16) - 0.2;
        if (foldEdge <= 0.015) {
          const foldD = Math.max(0.58 - x, y - 0.36, foldEdge);
          const foldCov = clamp(0.5 - foldD / aa);
          blendPixel(buf, idx, 138, 180, 248, foldCov * 0.9);
        }
      }

      // Crescent moon symbol in center-left of page (#8ab4f8)
      const moonOuter = Math.hypot(x - 0.45, y - 0.43) - 0.125;
      const moonInner = Math.hypot(x - 0.50, y - 0.40) - 0.105;
      const moonD = Math.max(moonOuter, -moonInner);
      const moonCov = clamp(0.5 - moonD / aa);
      if (moonCov > 0) {
        blendPixel(buf, idx, 138, 180, 248, moonCov);
      }

      // Subtle text lines at bottom of page (#e8eaed)
      const line1 = roundedRectDist(x, y, 0.31, 0.63, 0.38, 0.045, 0.02);
      const line2 = roundedRectDist(x, y, 0.31, 0.715, 0.27, 0.045, 0.02);
      const lineCov = Math.max(clamp(0.5 - line1 / aa), clamp(0.5 - line2 / aa));
      if (lineCov > 0) {
        blendPixel(buf, idx, 232, 234, 237, lineCov * 0.85);
      }
    }
  }

  return encodePng(size, size, buf);
}

function build() {
  if (!fs.existsSync(pdfjsPkgDir)) {
    throw new Error("pdfjs-dist is not installed. Run `npm install` first.");
  }

  fs.rmSync(distDir, { recursive: true, force: true });
  ensureDir(distDir);

  // Copy extension source files
  copyDir(srcDir, distDir);

  // Generate extension PNG icons
  const iconsDir = path.join(distDir, "icons");
  ensureDir(iconsDir);
  for (const size of [16, 32, 48, 128]) {
    fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), renderIconPng(size));
  }

  // Copy only the required pdfjs-dist runtime assets + Apache-2.0 LICENSE
  const pdfjsDest = path.join(distDir, "pdfjs");
  const buildDest = path.join(pdfjsDest, "build");
  const webDest = path.join(pdfjsDest, "web");
  ensureDir(buildDest);
  ensureDir(webDest);

  fs.copyFileSync(path.join(pdfjsPkgDir, "LICENSE"), path.join(pdfjsDest, "LICENSE"));
  fs.copyFileSync(
    path.join(pdfjsPkgDir, "build", "pdf.min.mjs"),
    path.join(buildDest, "pdf.mjs")
  );
  fs.copyFileSync(
    path.join(pdfjsPkgDir, "build", "pdf.worker.min.mjs"),
    path.join(buildDest, "pdf.worker.mjs")
  );
  fs.copyFileSync(
    path.join(pdfjsPkgDir, "web", "pdf_viewer.mjs"),
    path.join(webDest, "pdf_viewer.mjs")
  );
  fs.copyFileSync(
    path.join(pdfjsPkgDir, "web", "pdf_viewer.css"),
    path.join(webDest, "pdf_viewer.css")
  );

  for (const subDir of ["web/images", "cmaps", "standard_fonts", "wasm", "iccs"]) {
    const srcSub = path.join(pdfjsPkgDir, subDir);
    if (fs.existsSync(srcSub)) {
      copyDir(srcSub, path.join(pdfjsDest, subDir));
    }
  }

  console.log(`Built Dark PDF Viewer into ${distDir}`);
}

build();
