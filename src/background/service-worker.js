import { buildViewerUrl, getHeaderValue, isPdfResponse } from "../shared/pdf-detection.js";

const BYPASS_STORAGE_KEY = "pdfBypassUrls";
const REFERER_STORAGE_KEY = "pdfNavReferers";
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

async function saveTabReferer(tabId, referer) {
  if (tabId < 0 || !referer || !chrome.storage?.session) return;
  const data = await chrome.storage.session.get(REFERER_STORAGE_KEY);
  const map = data[REFERER_STORAGE_KEY] || {};
  map[String(tabId)] = referer;
  await chrome.storage.session.set({ [REFERER_STORAGE_KEY]: map });
}

async function getTabReferer(tabId) {
  if (tabId < 0 || !chrome.storage?.session) return "";
  const data = await chrome.storage.session.get(REFERER_STORAGE_KEY);
  const map = data[REFERER_STORAGE_KEY] || {};
  return typeof map[String(tabId)] === "string" ? map[String(tabId)] : "";
}

async function clearTabState(tabId) {
  if (tabId < 0) return;
  if (chrome.declarativeNetRequest?.updateSessionRules) {
    await chrome.declarativeNetRequest
      .updateSessionRules({ removeRuleIds: [Math.max(1, tabId)] })
      .catch(() => {});
  }
  if (chrome.storage?.session) {
    const data = await chrome.storage.session.get(REFERER_STORAGE_KEY);
    const map = data[REFERER_STORAGE_KEY] || {};
    if (String(tabId) in map) {
      delete map[String(tabId)];
      await chrome.storage.session.set({ [REFERER_STORAGE_KEY]: map });
    }
  }
}

async function ensureFetchHeaderRule(tabId, targetUrl) {
  if (tabId < 0 || !/^https?:\/\//i.test(targetUrl)) return;
  if (!chrome.declarativeNetRequest?.updateSessionRules) return;

  let hostname = "";
  let fallbackReferer = "";
  try {
    const parsed = new URL(targetUrl);
    hostname = parsed.hostname;
    fallbackReferer = `${parsed.origin}/`;
  } catch {
    return;
  }

  const capturedReferer = await getTabReferer(tabId);
  const refererToUse = /^https?:\/\//i.test(capturedReferer) ? capturedReferer : fallbackReferer;
  const ruleId = Math.max(1, tabId);

  const rule = {
    id: ruleId,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        { header: "Origin", operation: "remove" },
        { header: "Referer", operation: "set", value: refererToUse },
      ],
    },
    condition: {
      requestDomains: [hostname],
      initiatorDomains: [chrome.runtime.id],
      tabIds: [tabId],
      resourceTypes: ["xmlhttprequest", "other"],
    },
  };

  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId],
    addRules: [rule],
  });
}

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0 || details.type !== "main_frame") return;
    const referer = getHeaderValue(details.requestHeaders, "referer");
    if (/^https?:\/\//i.test(referer)) {
      saveTabReferer(details.tabId, referer).catch(() => {});
    }
  },
  {
    urls: ["http://*/*", "https://*/*"],
    types: ["main_frame"],
  },
  ["requestHeaders", "extraHeaders"]
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || !isPdfResponse(details)) {
      return;
    }

    const viewerBaseUrl = chrome.runtime.getURL("viewer/viewer.html");
    const targetUrl = details.url;

    isUrlBypassed(targetUrl)
      .then(async (bypassed) => {
        if (bypassed) return;
        await ensureFetchHeaderRule(details.tabId, targetUrl).catch(() => {});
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

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTabState(tabId).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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

  if (message.type === "PREPARE_FETCH_HEADERS" && typeof message.url === "string") {
    const tabId = sender?.tab?.id ?? -1;
    ensureFetchHeaderRule(tabId, message.url)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
