import { buildViewerUrl, isPdfResponse } from "../shared/pdf-detection.js";

const BYPASS_STORAGE_KEY = "pdfBypassUrls";
const BYPASS_TTL_MS = 30_000;

async function getBypassMap() {
  if (!chrome.storage?.session) return {};
  const data = await chrome.storage.session.get(BYPASS_STORAGE_KEY);
  const map = data[BYPASS_STORAGE_KEY] || {};
  const now = Date.now();
  const pruned = {};
  let changed = false;
  for (const [url, expiresAt] of Object.entries(map)) {
    if (typeof expiresAt === "number" && expiresAt > now) {
      pruned[url] = expiresAt;
    } else {
      changed = true;
    }
  }
  if (changed) {
    await chrome.storage.session.set({ [BYPASS_STORAGE_KEY]: pruned });
  }
  return pruned;
}

async function addBypassUrl(url) {
  if (!url || !chrome.storage?.session) return;
  const map = await getBypassMap();
  map[url] = Date.now() + BYPASS_TTL_MS;
  await chrome.storage.session.set({ [BYPASS_STORAGE_KEY]: map });
}

async function isUrlBypassed(url) {
  if (!url) return false;
  const map = await getBypassMap();
  return typeof map[url] === "number" && map[url] > Date.now();
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || !isPdfResponse(details)) {
      return;
    }

    const viewerBaseUrl = chrome.runtime.getURL("viewer/viewer.html");
    const targetUrl = details.url;

    isUrlBypassed(targetUrl)
      .then((bypassed) => {
        if (bypassed) return;
        const viewerUrl = buildViewerUrl(viewerBaseUrl, targetUrl);
        chrome.tabs.update(details.tabId, { url: viewerUrl }).catch(() => {});
      })
      .catch(() => {});
  },
  {
    urls: ["http://*/*", "https://*/*"],
    types: ["main_frame"],
  },
  ["responseHeaders"]
);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type === "ADD_BYPASS" && typeof message.url === "string") {
    addBypassUrl(message.url)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "SHOULD_INTERCEPT" && typeof message.url === "string") {
    isUrlBypassed(message.url)
      .then((bypassed) => sendResponse({ intercept: !bypassed }))
      .catch(() => sendResponse({ intercept: true }));
    return true;
  }

  return false;
});
