import { pdfjsLib } from "./pdfjs-init.js";
import {
  EventBus,
  FindState,
  LinkTarget,
  PDFFindController,
  PDFHistory,
  PDFLinkService,
  PDFViewer,
  RenderingStates,
} from "../pdfjs/web/pdf_viewer.mjs";
import { getDisplayFilename } from "../shared/pdf-detection.js";
import { loadPrefs, savePrefs, subscribePrefs } from "../shared/storage.js";
import { computeWheelZoomScale } from "../shared/zoom-helpers.js";
import { TemporaryInkOverlay } from "./ink-overlay.js";

const PDFJS_ASSETS = {
  cMapUrl: "../pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "../pdfjs/standard_fonts/",
  wasmUrl: "../pdfjs/wasm/",
  iccUrl: "../pdfjs/iccs/",
  isEvalSupported: false,
  enableXfa: false,
  withCredentials: true,
  canvasMaxAreaInBytes: 4 * 1024 * 1024,
  verbosity: 0,
};
const MAX_CANVAS_PIXELS = 3_145_728;
const PDF_CLEANUP_IDLE_MS = 1500;

const els = {
  docTitle: document.getElementById("docTitle"),
  prevPageBtn: document.getElementById("prevPageBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),
  pageInput: document.getElementById("pageInput"),
  pageCount: document.getElementById("pageCount"),
  zoomOutBtn: document.getElementById("zoomOutBtn"),
  zoomInput: document.getElementById("zoomInput"),
  zoomInBtn: document.getElementById("zoomInBtn"),
  fitToggleBtn: document.getElementById("fitToggleBtn"),
  fitIconWidth: document.getElementById("fitIconWidth"),
  fitIconPage: document.getElementById("fitIconPage"),
  rotateCcwBtn: document.getElementById("rotateCcwBtn"),
  rotateCwBtn: document.getElementById("rotateCwBtn"),
  drawToggleBtn: document.getElementById("drawToggleBtn"),
  darkModeBtn: document.getElementById("darkModeBtn"),
  findToggleBtn: document.getElementById("findToggleBtn"),
  downloadBtn: document.getElementById("downloadBtn"),
  printBtn: document.getElementById("printBtn"),
  loadingBar: document.getElementById("loadingBar"),
  loadingProgress: document.getElementById("loadingProgress"),
  findBar: document.getElementById("findBar"),
  findInput: document.getElementById("findInput"),
  findCount: document.getElementById("findCount"),
  findPrevBtn: document.getElementById("findPrevBtn"),
  findNextBtn: document.getElementById("findNextBtn"),
  findCloseBtn: document.getElementById("findCloseBtn"),
  viewerContainer: document.getElementById("viewerContainer"),
  viewer: document.getElementById("viewer"),
  inkCanvas: document.getElementById("inkCanvas"),
  inkBar: document.getElementById("inkBar"),
  inkAutoFadeBtn: document.getElementById("inkAutoFadeBtn"),
  inkClearBtn: document.getElementById("inkClearBtn"),
  inkCloseBtn: document.getElementById("inkCloseBtn"),
  pickerOverlay: document.getElementById("pickerOverlay"),
  localFileInput: document.getElementById("localFileInput"),
  chooseFileBtn: document.getElementById("chooseFileBtn"),
  errorOverlay: document.getElementById("errorOverlay"),
  errorMessage: document.getElementById("errorMessage"),
  retryBtn: document.getElementById("retryBtn"),
  fallbackBtn: document.getElementById("fallbackBtn"),
  passwordModal: document.getElementById("passwordModal"),
  passwordForm: document.getElementById("passwordForm"),
  passwordMessage: document.getElementById("passwordMessage"),
  passwordInput: document.getElementById("passwordInput"),
  passwordCancelBtn: document.getElementById("passwordCancelBtn"),
  printStatus: document.getElementById("printStatus"),
  printContainer: document.getElementById("printContainer"),
};

const state = {
  darkMode: true,
  zoomMode: "auto",
  sourceUrl: "",
  filename: "Document.pdf",
  pdfDocument: null,
  loadingTask: null,
  isPrinting: false,
  zoomSaveTimer: 0,
  cacheTrimTimer: 0,
  documentCleanupTimer: 0,
};

const inkOverlay = new TemporaryInkOverlay({
  canvas: els.inkCanvas,
  viewerContainer: els.viewerContainer,
  viewerElement: els.viewer,
  onModeChange: (active) => {
    els.drawToggleBtn.setAttribute("aria-pressed", String(active));
    els.inkBar.hidden = !active;
  },
});

const eventBus = new EventBus();
const linkService = new PDFLinkService({
  eventBus,
  externalLinkTarget: LinkTarget.BLANK,
  externalLinkRel: "noopener noreferrer nofollow",
});
const findController = new PDFFindController({ eventBus, linkService });
const pdfViewer = new PDFViewer({
  container: els.viewerContainer,
  viewer: els.viewer,
  eventBus,
  linkService,
  findController,
  annotationEditorMode: 0,
  annotationMode: 1,
  textLayerMode: 1,
  maxCanvasPixels: MAX_CANVAS_PIXELS,
  capCanvasAreaFactor: 110,
  enableDetailCanvas: false,
});
linkService.setViewer(pdfViewer);
const pdfHistory = new PDFHistory({ eventBus, linkService });
linkService.setHistory(pdfHistory);

function applyDarkMode(enabled) {
  state.darkMode = Boolean(enabled);
  document.documentElement.classList.toggle("dark-mode", state.darkMode);
  els.darkModeBtn.setAttribute("aria-pressed", String(state.darkMode));
  els.darkModeBtn.title = state.darkMode
    ? "Switch to Light Pages (Alt+Shift+D)"
    : "Switch to Dark Mode (Alt+Shift+D)";
}

function toggleDarkMode() {
  const next = !state.darkMode;
  applyDarkMode(next);
  savePrefs({ darkMode: next });
}

function setDocTitle(name) {
  state.filename = name || "Document.pdf";
  els.docTitle.textContent = state.filename;
  els.docTitle.title = state.filename;
  document.title = state.filename;
}

function updatePageControls() {
  const count = state.pdfDocument?.numPages || 0;
  const current = count > 0 ? pdfViewer.currentPageNumber : 0;
  els.pageCount.textContent = String(count);
  if (document.activeElement !== els.pageInput) {
    els.pageInput.value = String(current);
  }
  els.prevPageBtn.disabled = count === 0 || current <= 1;
  els.nextPageBtn.disabled = count === 0 || current >= count;
}

function updateZoomControls() {
  const scale = pdfViewer.currentScale || 1;
  if (document.activeElement !== els.zoomInput) {
    els.zoomInput.value = `${Math.round(scale * 100)}%`;
  }
  const mode = pdfViewer.currentScaleValue;
  const isFitPage = mode === "page-fit";
  els.fitIconWidth.hidden = isFitPage;
  els.fitIconPage.hidden = !isFitPage;
  els.fitToggleBtn.title = isFitPage ? "Fit to width" : "Fit to page";
}

function setDocumentControlsEnabled(enabled) {
  const buttons = [
    els.pageInput,
    els.zoomOutBtn,
    els.zoomInput,
    els.zoomInBtn,
    els.fitToggleBtn,
    els.rotateCcwBtn,
    els.rotateCwBtn,
    els.drawToggleBtn,
    els.findToggleBtn,
    els.downloadBtn,
    els.printBtn,
  ];
  for (const el of buttons) {
    el.disabled = !enabled;
  }
  if (!enabled) {
    els.prevPageBtn.disabled = true;
    els.nextPageBtn.disabled = true;
    inkOverlay.setActive(false);
    inkOverlay.clear();
  }
}

function extractInitialPageFromUrl(rawUrl) {
  try {
    const hash = new URL(rawUrl).hash;
    const match = /[#&]page=(\d+)/i.exec(hash);
    return match ? Number.parseInt(match[1], 10) : null;
  } catch {
    return null;
  }
}

function requestPassword(reason) {
  return new Promise((resolve, reject) => {
    const isRetry = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
    els.passwordMessage.textContent = isRetry
      ? "Incorrect password. Please try again."
      : "This PDF is password protected. Enter the password to open it.";
    els.passwordInput.value = "";
    els.passwordModal.hidden = false;
    els.passwordInput.focus();

    function cleanup() {
      els.passwordModal.hidden = true;
      els.passwordForm.removeEventListener("submit", onSubmit);
      els.passwordCancelBtn.removeEventListener("click", onCancel);
    }

    function onSubmit(event) {
      event.preventDefault();
      const value = els.passwordInput.value;
      cleanup();
      resolve(value);
    }

    function onCancel() {
      cleanup();
      reject(new Error("Password prompt cancelled."));
    }

    els.passwordForm.addEventListener("submit", onSubmit);
    els.passwordCancelBtn.addEventListener("click", onCancel);
  });
}

async function closeCurrentDocument() {
  clearTimeout(state.cacheTrimTimer);
  state.cacheTrimTimer = 0;
  clearTimeout(state.documentCleanupTimer);
  state.documentCleanupTimer = 0;

  if (state.loadingTask) {
    try {
      await state.loadingTask.destroy();
    } catch {
      // Ignore cleanup errors on aborted loads
    }
    state.loadingTask = null;
  }
  if (state.pdfDocument) {
    try {
      await state.pdfDocument.destroy();
    } catch {
      // Ignore cleanup errors
    }
    state.pdfDocument = null;
  }
  pdfViewer.setDocument(null);
  linkService.setDocument(null, null);
  findController.setDocument(null);
  setDocumentControlsEnabled(false);
}

async function openPdfSource(source, displayName) {
  els.pickerOverlay.hidden = true;
  els.errorOverlay.hidden = true;
  els.loadingBar.hidden = false;
  els.loadingProgress.style.width = "10%";
  setDocTitle(displayName);

  await closeCurrentDocument();

  const loadingTask = pdfjsLib.getDocument({
    ...PDFJS_ASSETS,
    ...source,
  });
  state.loadingTask = loadingTask;

  loadingTask.onProgress = ({ loaded, total }) => {
    if (total > 0) {
      const pct = Math.min(100, Math.max(8, Math.round((loaded / total) * 100)));
      els.loadingProgress.style.width = `${pct}%`;
    }
  };

  loadingTask.onPassword = (updatePassword, reason) => {
    requestPassword(reason)
      .then((password) => updatePassword(password))
      .catch(() => loadingTask.destroy());
  };

  try {
    const pdfDocument = await loadingTask.promise;
    if (state.loadingTask !== loadingTask) return;

    state.pdfDocument = pdfDocument;
    pdfViewer.setDocument(pdfDocument);
    linkService.setDocument(pdfDocument, null);
    findController.setDocument(pdfDocument);

    const metadata = await pdfDocument.getMetadata().catch(() => null);
    const metaTitle = metadata?.info?.Title?.trim();
    if (metaTitle && state.filename === "Document.pdf") {
      setDocTitle(metaTitle);
    }

    setDocumentControlsEnabled(true);
    updatePageControls();
    els.loadingProgress.style.width = "100%";
    setTimeout(() => {
      els.loadingBar.hidden = true;
    }, 180);
  } catch (err) {
    els.loadingBar.hidden = true;
    if (err?.name === "AbortException") return;
    if (err?.status === 403 && state.sourceUrl) {
      await fallbackToBrowserViewer();
      return;
    }
    showLoadError(err);
  }
}

function showLoadError(err) {
  setDocumentControlsEnabled(false);
  els.errorMessage.textContent = err?.message
    ? `Could not display this PDF (${err.message}).`
    : "Could not display this PDF in the extension viewer.";
  els.fallbackBtn.hidden = !/^(https?|file):/i.test(state.sourceUrl);
  els.errorOverlay.hidden = false;
}

async function fallbackToBrowserViewer() {
  if (!state.sourceUrl) return;
  try {
    await chrome.runtime.sendMessage({ type: "ADD_BYPASS", url: state.sourceUrl });
  } catch {
    // Proceed even if service worker wakeup fails
  }
  window.location.replace(state.sourceUrl);
}

function openLocalFile(file) {
  if (!file) return;
  state.sourceUrl = "";
  file.arrayBuffer().then((buffer) => {
    openPdfSource({ data: new Uint8Array(buffer) }, file.name || "Local Document.pdf");
  });
}

async function downloadCurrentPdf() {
  if (!state.pdfDocument) return;
  try {
    const bytes = await state.pdfDocument.getData();
    const blob = new Blob([bytes], { type: "application/pdf" });
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = state.filename.toLowerCase().endsWith(".pdf")
      ? state.filename
      : `${state.filename}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch {
    if (state.sourceUrl) {
      const anchor = document.createElement("a");
      anchor.href = state.sourceUrl;
      anchor.download = state.filename;
      anchor.click();
    }
  }
}

async function printCurrentPdf() {
  if (!state.pdfDocument || state.isPrinting) return;
  state.isPrinting = true;
  els.printStatus.hidden = false;
  els.printContainer.replaceChildren();

  const printScale = 150 / 72;
  try {
    for (let pageNum = 1; pageNum <= state.pdfDocument.numPages; pageNum++) {
      const page = await state.pdfDocument.getPage(pageNum);
      const viewport = page.getViewport({
        scale: printScale,
        rotation: (page.rotate + pdfViewer.pagesRotation) % 360,
      });
      const wrapper = document.createElement("div");
      wrapper.className = "print-page";
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d", { alpha: false });
      await page.render({ canvasContext: ctx, viewport }).promise;
      wrapper.appendChild(canvas);
      els.printContainer.appendChild(wrapper);
    }
    els.printStatus.hidden = true;
    window.print();
  } catch {
    els.printStatus.hidden = true;
    els.printContainer.replaceChildren();
    state.isPrinting = false;
  }
}

function cleanupPrintContainer() {
  els.printContainer.replaceChildren();
  state.isPrinting = false;
}

function openFindBar() {
  els.findBar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) {
    dispatchFind("", false);
  }
}

function closeFindBar() {
  if (els.findBar.hidden) return;
  els.findBar.hidden = true;
  els.findCount.textContent = "";
  els.findCount.classList.remove("not-found");
  eventBus.dispatch("findbarclose", { source: window });
  els.viewerContainer.focus();
}

function dispatchFind(type, findPrevious = false) {
  eventBus.dispatch("find", {
    source: window,
    type,
    query: els.findInput.value,
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
    findPrevious,
  });
}

function stepZoom(direction) {
  if (!state.pdfDocument) return;
  if (direction > 0) {
    pdfViewer.increaseScale();
  } else {
    pdfViewer.decreaseScale();
  }
  const val = String(pdfViewer.currentScale);
  state.zoomMode = val;
  savePrefs({ zoomMode: val });
}

function scheduleSaveZoom(scaleValue) {
  state.zoomMode = scaleValue;
  if (state.zoomSaveTimer) {
    clearTimeout(state.zoomSaveTimer);
  }
  state.zoomSaveTimer = window.setTimeout(() => {
    state.zoomSaveTimer = 0;
    savePrefs({ zoomMode: scaleValue });
  }, 250);
}

function handleWheelZoom(event) {
  if (!event.ctrlKey && !event.metaKey) {
    return;
  }
  event.preventDefault();
  if (!state.pdfDocument || event.deltaY === 0) {
    return;
  }

  const prevScale = pdfViewer.currentScale || 1;
  const nextScale = computeWheelZoomScale(prevScale, event.deltaY, event.deltaMode);
  if (nextScale === prevScale) {
    return;
  }

  const rect = els.viewerContainer.getBoundingClientRect();
  const offsetX = event.clientX - rect.left;
  const offsetY = event.clientY - rect.top;
  const contentX = (els.viewerContainer.scrollLeft + offsetX) / prevScale;
  const contentY = (els.viewerContainer.scrollTop + offsetY) / prevScale;

  pdfViewer.currentScale = nextScale;
  els.viewerContainer.scrollLeft = contentX * nextScale - offsetX;
  els.viewerContainer.scrollTop = contentY * nextScale - offsetY;

  scheduleSaveZoom(String(nextScale));
}

function applyZoomInput() {
  if (!state.pdfDocument) return;
  const raw = els.zoomInput.value.trim().replace("%", "");
  const numeric = Number.parseFloat(raw);
  if (Number.isFinite(numeric) && numeric >= 10 && numeric <= 1000) {
    const value = String(numeric / 100);
    pdfViewer.currentScaleValue = value;
    state.zoomMode = value;
    savePrefs({ zoomMode: value });
  }
  updateZoomControls();
}

function applyPageInput() {
  if (!state.pdfDocument) return;
  const page = Number.parseInt(els.pageInput.value.trim(), 10);
  if (Number.isFinite(page) && page >= 1 && page <= state.pdfDocument.numPages) {
    pdfViewer.currentPageNumber = page;
  }
  updatePageControls();
}

function trimPageCache(margin = 1) {
  if (!state.pdfDocument) return;
  const current = pdfViewer.currentPageNumber || 1;
  const cachedViews = pdfViewer.getCachedPageViews?.();
  if (!cachedViews) return;

  const containerRect = els.viewerContainer.getBoundingClientRect();
  for (const pageView of cachedViews) {
    if (
      !pageView ||
      pageView.renderingState === RenderingStates.RUNNING ||
      pageView.renderingState === RenderingStates.PAUSED
    ) {
      continue;
    }
    if (Math.abs(pageView.id - current) <= margin) {
      continue;
    }
    const pageRect = pageView.div?.getBoundingClientRect();
    if (
      pageRect &&
      pageRect.bottom >= containerRect.top &&
      pageRect.top <= containerRect.bottom
    ) {
      continue;
    }
    pageView.destroy();
  }
}

function scheduleTrimPageCache() {
  if (state.cacheTrimTimer) {
    clearTimeout(state.cacheTrimTimer);
  }
  state.cacheTrimTimer = window.setTimeout(() => {
    state.cacheTrimTimer = 0;
    trimPageCache(1);
  }, 350);
}

function scheduleDocumentCleanup() {
  clearTimeout(state.documentCleanupTimer);
  state.documentCleanupTimer = 0;
  if (!document.hidden || !state.pdfDocument || state.isPrinting) return;

  state.documentCleanupTimer = window.setTimeout(async () => {
    state.documentCleanupTimer = 0;
    const pdfDocument = state.pdfDocument;
    if (
      !document.hidden ||
      !pdfDocument ||
      state.isPrinting
    ) {
      return;
    }

    for (let pageNumber = 1; pageNumber <= pdfViewer.pagesCount; pageNumber++) {
      const pageView = pdfViewer.getPageView(pageNumber - 1);
      if (
        pageView?.renderingState === RenderingStates.RUNNING ||
        pageView?.renderingState === RenderingStates.PAUSED
      ) {
        return;
      }
    }

    trimPageCache(0);
    try {
      await pdfDocument.cleanup();
    } catch (error) {
      console.warn("PDF.js could not clean up idle document resources.", error);
    }
  }, PDF_CLEANUP_IDLE_MS);
}

function wireEvents() {
  eventBus.on("pagesinit", () => {
    pdfViewer.currentScaleValue = state.zoomMode || "auto";
    const initialPage = extractInitialPageFromUrl(state.sourceUrl);
    if (initialPage && initialPage >= 1 && initialPage <= state.pdfDocument.numPages) {
      pdfViewer.currentPageNumber = initialPage;
    }
    updatePageControls();
    updateZoomControls();
    inkOverlay.resize();
  });

  eventBus.on("pagechanging", () => {
    updatePageControls();
    scheduleTrimPageCache();
  });

  eventBus.on("pagerendered", () => {
    scheduleTrimPageCache();
    scheduleDocumentCleanup();
  });

  eventBus.on("scalechanging", () => {
    updateZoomControls();
    inkOverlay.resize();
  });

  eventBus.on("rotationchanging", () => {
    inkOverlay.clear();
  });

  eventBus.on("updatefindmatchescount", ({ matchesCount }) => {
    updateFindStatus(matchesCount);
  });

  eventBus.on("updatefindcontrolstate", ({ state: findState, matchesCount }) => {
    if (findState === FindState.NOT_FOUND) {
      els.findCount.textContent = els.findInput.value ? "0 / 0" : "";
      els.findCount.classList.toggle("not-found", Boolean(els.findInput.value));
      return;
    }
    if (matchesCount) {
      updateFindStatus(matchesCount);
    }
  });

  els.prevPageBtn.addEventListener("click", () => {
    if (pdfViewer.currentPageNumber > 1) {
      pdfViewer.currentPageNumber -= 1;
    }
  });

  els.nextPageBtn.addEventListener("click", () => {
    if (state.pdfDocument && pdfViewer.currentPageNumber < state.pdfDocument.numPages) {
      pdfViewer.currentPageNumber += 1;
    }
  });

  els.pageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyPageInput();
      els.pageInput.blur();
    }
  });
  els.pageInput.addEventListener("blur", applyPageInput);

  els.zoomOutBtn.addEventListener("click", () => stepZoom(-1));

  els.zoomInBtn.addEventListener("click", () => stepZoom(1));

  els.zoomInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyZoomInput();
      els.zoomInput.blur();
    }
  });
  els.zoomInput.addEventListener("blur", applyZoomInput);

  els.fitToggleBtn.addEventListener("click", () => {
    const nextMode = pdfViewer.currentScaleValue === "page-width" ? "page-fit" : "page-width";
    pdfViewer.currentScaleValue = nextMode;
    state.zoomMode = nextMode;
    savePrefs({ zoomMode: nextMode });
    updateZoomControls();
  });

  els.rotateCcwBtn.addEventListener("click", () => {
    pdfViewer.pagesRotation = (pdfViewer.pagesRotation + 270) % 360;
  });

  els.rotateCwBtn.addEventListener("click", () => {
    pdfViewer.pagesRotation = (pdfViewer.pagesRotation + 90) % 360;
  });

  els.drawToggleBtn.addEventListener("click", () => {
    inkOverlay.setActive(!inkOverlay.active);
  });
  els.inkAutoFadeBtn.addEventListener("click", () => {
    const next = !inkOverlay.autoFade;
    inkOverlay.setAutoFade(next);
    els.inkAutoFadeBtn.setAttribute("aria-pressed", String(next));
  });
  els.inkClearBtn.addEventListener("click", () => {
    inkOverlay.clear();
  });
  els.inkCloseBtn.addEventListener("click", () => {
    inkOverlay.setActive(false);
  });
  for (const dot of els.inkBar.querySelectorAll(".ink-dot")) {
    dot.addEventListener("click", () => {
      for (const other of els.inkBar.querySelectorAll(".ink-dot")) {
        const isCurrent = other === dot;
        other.classList.toggle("selected", isCurrent);
        other.setAttribute("aria-checked", String(isCurrent));
      }
      inkOverlay.setColor(dot.dataset.color);
    });
  }

  els.darkModeBtn.addEventListener("click", toggleDarkMode);
  els.findToggleBtn.addEventListener("click", () => {
    if (els.findBar.hidden) openFindBar();
    else closeFindBar();
  });
  els.downloadBtn.addEventListener("click", downloadCurrentPdf);
  els.printBtn.addEventListener("click", printCurrentPdf);

  els.findInput.addEventListener("input", () => dispatchFind("", false));
  els.findInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      dispatchFind("again", event.shiftKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeFindBar();
    }
  });
  els.findPrevBtn.addEventListener("click", () => dispatchFind("again", true));
  els.findNextBtn.addEventListener("click", () => dispatchFind("again", false));
  els.findCloseBtn.addEventListener("click", closeFindBar);

  els.chooseFileBtn.addEventListener("click", () => els.localFileInput.click());
  els.localFileInput.addEventListener("change", () => {
    const file = els.localFileInput.files?.[0];
    if (file) openLocalFile(file);
  });

  els.retryBtn.addEventListener("click", () => {
    if (state.sourceUrl) {
      openPdfSource({ url: state.sourceUrl }, getDisplayFilename(state.sourceUrl));
    }
  });
  els.fallbackBtn.addEventListener("click", fallbackToBrowserViewer);

  window.addEventListener("afterprint", cleanupPrintContainer);
  window.addEventListener("resize", () => {
    const current = pdfViewer.currentScaleValue;
    if (current === "auto" || current === "page-fit" || current === "page-width") {
      pdfViewer.currentScaleValue = current;
    }
  });

  window.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file && (file.type === "application/pdf" || /\.pdf$/i.test(file.name))) {
      openLocalFile(file);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      trimPageCache(0);
      scheduleDocumentCleanup();
    } else {
      clearTimeout(state.documentCleanupTimer);
      state.documentCleanupTimer = 0;
    }
  });
  window.addEventListener("wheel", handleWheelZoom, { passive: false });
  window.addEventListener("keydown", handleGlobalKeydown);
}

function updateFindStatus(matchesCount) {
  if (!els.findInput.value) {
    els.findCount.textContent = "";
    els.findCount.classList.remove("not-found");
    return;
  }
  const { current, total } = matchesCount;
  els.findCount.textContent = `${current} / ${total}`;
  els.findCount.classList.toggle("not-found", total === 0);
}

function handleGlobalKeydown(event) {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (event.altKey && event.shiftKey && key === "d") {
    event.preventDefault();
    toggleDarkMode();
    return;
  }
  if (event.altKey && event.shiftKey && key === "i") {
    event.preventDefault();
    if (state.pdfDocument) {
      inkOverlay.setActive(!inkOverlay.active);
    }
    return;
  }
  if (mod && key === "f") {
    event.preventDefault();
    openFindBar();
    return;
  }
  if (event.key === "F3") {
    event.preventDefault();
    if (els.findBar.hidden) openFindBar();
    else dispatchFind("again", event.shiftKey);
    return;
  }
  if (mod && key === "p") {
    event.preventDefault();
    printCurrentPdf();
    return;
  }
  if (mod && key === "s") {
    event.preventDefault();
    downloadCurrentPdf();
    return;
  }
  if (mod && (key === "=" || key === "+")) {
    event.preventDefault();
    stepZoom(1);
    return;
  }
  if (mod && key === "-") {
    event.preventDefault();
    stepZoom(-1);
    return;
  }
  if (mod && key === "0") {
    event.preventDefault();
    pdfViewer.currentScaleValue = "auto";
    state.zoomMode = "auto";
    savePrefs({ zoomMode: "auto" });
    return;
  }
  if (event.key === "Escape") {
    if (!els.findBar.hidden) {
      event.preventDefault();
      closeFindBar();
      return;
    }
    if (inkOverlay.active) {
      event.preventDefault();
      inkOverlay.setActive(false);
    }
  }
}

async function init() {
  setDocumentControlsEnabled(false);

  const prefs = await loadPrefs();
  state.zoomMode = prefs.zoomMode;
  applyDarkMode(prefs.darkMode);

  subscribePrefs((changes) => {
    if (typeof changes.darkMode === "boolean") {
      applyDarkMode(changes.darkMode);
    }
  });

  wireEvents();

  const params = new URLSearchParams(window.location.search);
  const fileParam = params.get("file");

  if (fileParam) {
    state.sourceUrl = fileParam;
    await openPdfSource({ url: fileParam }, getDisplayFilename(fileParam));
  } else {
    setDocTitle("Open Local PDF");
    els.pickerOverlay.hidden = false;
  }
}

init();
