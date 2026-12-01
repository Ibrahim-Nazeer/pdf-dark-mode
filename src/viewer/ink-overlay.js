import { computeStrokeAlpha } from "../shared/ink-math.js";

/**
 * Temporary auto-fading presentation ink overlay anchored to PDF pages.
 */
export class TemporaryInkOverlay {
  /**
   * @param {{
   *   canvas: HTMLCanvasElement,
   *   viewerContainer: HTMLElement,
   *   viewerElement: HTMLElement,
   *   onModeChange?: (active: boolean) => void
   * }} options
   */
  constructor({ canvas, viewerContainer, viewerElement, onModeChange }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.viewerContainer = viewerContainer;
    this.viewerElement = viewerElement;
    this.onModeChange = onModeChange;

    this.active = false;
    this.autoFade = true;
    this.color = "#ff5252";
    this.lineWidth = 3.5;
    this.strokes = [];
    this.activeStrokesByPointer = new Map();
    this.rafId = 0;

    this.#bindEvents();
    this.resize();
  }

  setActive(enabled) {
    const next = Boolean(enabled);
    if (this.active === next) return;
    this.active = next;
    this.canvas.classList.toggle("active", next);
    document.body.classList.toggle("ink-drawing", next);
    if (!next) {
      this.#finishAllActiveStrokes();
    }
    this.resize();
    this.onModeChange?.(next);
  }

  setColor(color) {
    if (color) {
      this.color = color;
    }
  }

  setAutoFade(enabled) {
    const next = Boolean(enabled);
    if (this.autoFade === next) return;
    this.autoFade = next;
    if (next) {
      const now = performance.now();
      for (const stroke of this.strokes) {
        stroke.autoFade = true;
        if (stroke.endedAt != null) {
          stroke.endedAt = now;
        }
      }
      this.requestRender();
    }
  }

  clear() {
    this.strokes = [];
    this.activeStrokesByPointer.clear();
    this.#stopLoop();
    this.resize();
  }

  resize() {
    if (!this.active && this.strokes.length === 0) {
      this.#releaseCanvas();
      return;
    }
    this.canvas.hidden = false;
    const width = this.viewerContainer.clientWidth;
    const height = this.viewerContainer.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.render();
  }

  #releaseCanvas() {
    this.canvas.hidden = true;
    this.canvas.style.width = "0px";
    this.canvas.style.height = "0px";
    if (this.canvas.width !== 1 || this.canvas.height !== 1) {
      this.canvas.width = 1;
      this.canvas.height = 1;
    }
  }

  requestRender() {
    const needsAnimation = this.strokes.some((stroke) => stroke.autoFade !== false);
    if (!needsAnimation) {
      this.render();
      return;
    }
    if (!this.rafId) {
      this.rafId = window.requestAnimationFrame(() => this.#tick());
    }
  }

  #bindEvents() {
    this.canvas.addEventListener("pointerdown", (e) => this.#onPointerDown(e));
    this.canvas.addEventListener("pointermove", (e) => this.#onPointerMove(e));
    this.canvas.addEventListener("pointerup", (e) => this.#onPointerEnd(e));
    this.canvas.addEventListener("pointercancel", (e) => this.#onPointerEnd(e));
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.active || e.ctrlKey || e.metaKey) return;
        this.viewerContainer.scrollBy({ left: e.deltaX, top: e.deltaY });
      },
      { passive: true }
    );
    this.viewerContainer.addEventListener("scroll", () => this.render(), { passive: true });
    window.addEventListener("resize", () => this.resize());
  }

  #findAnchorElement(clientX, clientY) {
    const pages = this.viewerElement.querySelectorAll(".page");
    let closest = null;
    let bestDist = Infinity;

    for (const page of pages) {
      const rect = page.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return page;
      }
      const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
      const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        closest = page;
      }
    }

    return closest || this.viewerElement;
  }

  #toNormalizedPoint(anchorEl, clientX, clientY) {
    const rect = anchorEl.getBoundingClientRect();
    const width = rect.width || 1;
    const height = rect.height || 1;
    return {
      nx: (clientX - rect.left) / width,
      ny: (clientY - rect.top) / height,
    };
  }

  #onPointerDown(event) {
    if (!this.active) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    this.canvas.setPointerCapture?.(event.pointerId);

    const anchorEl = this.#findAnchorElement(event.clientX, event.clientY);
    const pageNumber = anchorEl?.dataset?.pageNumber || null;
    const point = this.#toNormalizedPoint(anchorEl, event.clientX, event.clientY);

    const stroke = {
      pageNumber,
      anchorEl,
      color: this.color,
      width: this.lineWidth,
      autoFade: this.autoFade,
      points: [point],
      endedAt: null,
    };

    this.strokes.push(stroke);
    this.activeStrokesByPointer.set(event.pointerId, stroke);
    this.requestRender();
  }

  #onPointerMove(event) {
    const stroke = this.activeStrokesByPointer.get(event.pointerId);
    if (!stroke) return;

    const anchorEl = this.#resolveAnchorElement(stroke);
    if (!anchorEl) return;

    const events = event.getCoalescedEvents ? event.getCoalescedEvents() : [event];
    for (const sample of events) {
      const pt = this.#toNormalizedPoint(anchorEl, sample.clientX, sample.clientY);
      const prev = stroke.points[stroke.points.length - 1];
      if (!prev || Math.hypot(pt.nx - prev.nx, pt.ny - prev.ny) > 0.001) {
        stroke.points.push(pt);
      }
    }
    this.requestRender();
  }

  #onPointerEnd(event) {
    const stroke = this.activeStrokesByPointer.get(event.pointerId);
    if (!stroke) return;
    stroke.endedAt = performance.now();
    this.activeStrokesByPointer.delete(event.pointerId);
    this.requestRender();
  }

  #finishAllActiveStrokes() {
    const now = performance.now();
    for (const stroke of this.activeStrokesByPointer.values()) {
      stroke.endedAt = now;
    }
    this.activeStrokesByPointer.clear();
  }

  #resolveAnchorElement(stroke) {
    if (stroke.pageNumber) {
      const livePage = this.viewerElement.querySelector(
        `.page[data-page-number="${stroke.pageNumber}"]`
      );
      if (livePage) {
        stroke.anchorEl = livePage;
        return livePage;
      }
    }
    return stroke.anchorEl?.isConnected ? stroke.anchorEl : this.viewerElement;
  }

  #tick() {
    this.rafId = 0;
    const now = performance.now();
    this.strokes = this.strokes.filter((stroke) => computeStrokeAlpha(stroke, now) > 0);
    if (!this.active && this.strokes.length === 0) {
      this.#releaseCanvas();
      return;
    }
    this.render(now);

    if (this.strokes.some((stroke) => stroke.autoFade !== false)) {
      this.rafId = window.requestAnimationFrame(() => this.#tick());
    }
  }

  #stopLoop() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  render(now = performance.now()) {
    if (this.canvas.hidden) return;
    const ctx = this.ctx;
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const canvasRect = this.canvas.getBoundingClientRect();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width / dpr, this.canvas.height / dpr);

    for (const stroke of this.strokes) {
      const alpha = computeStrokeAlpha(stroke, now);
      if (alpha <= 0 || stroke.points.length === 0) continue;

      const anchorEl = this.#resolveAnchorElement(stroke);
      if (!anchorEl) continue;
      const rect = anchorEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const pts = stroke.points.map((p) => ({
        x: rect.left - canvasRect.left + p.nx * rect.width,
        y: rect.top - canvasRect.top + p.ny * rect.height,
      }));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = 4;

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }
}
