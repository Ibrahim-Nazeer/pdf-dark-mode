/**
 * Persistent preference storage wrapper for Dark PDF Viewer.
 */

export const DEFAULT_PREFS = Object.freeze({
  darkMode: true,
  zoomMode: "auto",
});

const STORAGE_KEYS = Object.keys(DEFAULT_PREFS);

/**
 * Reads persisted viewer preferences from chrome.storage.local.
 * @returns {Promise<{ darkMode: boolean, zoomMode: string }>}
 */
export async function loadPrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return { ...DEFAULT_PREFS };
  }
  const stored = await chrome.storage.local.get(STORAGE_KEYS);
  return {
    darkMode: typeof stored.darkMode === "boolean" ? stored.darkMode : DEFAULT_PREFS.darkMode,
    zoomMode: typeof stored.zoomMode === "string" && stored.zoomMode ? stored.zoomMode : DEFAULT_PREFS.zoomMode,
  };
}

/**
 * Persists a partial preference update into chrome.storage.local.
 * @param {Partial<{ darkMode: boolean, zoomMode: string }>} patch
 * @returns {Promise<void>}
 */
export async function savePrefs(patch) {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return;
  }
  await chrome.storage.local.set(patch);
}

/**
 * Subscribes to preference changes from other tabs or the extension popup.
 * @param {(changes: Partial<{ darkMode: boolean, zoomMode: string }>) => void} onChange
 * @returns {() => void} Unsubscribe callback.
 */
export function subscribePrefs(onChange) {
  if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
    return () => {};
  }
  const listener = (changes, areaName) => {
    if (areaName !== "local") return;
    const patch = {};
    if (changes.darkMode && typeof changes.darkMode.newValue === "boolean") {
      patch.darkMode = changes.darkMode.newValue;
    }
    if (changes.zoomMode && typeof changes.zoomMode.newValue === "string") {
      patch.zoomMode = changes.zoomMode.newValue;
    }
    if (Object.keys(patch).length > 0) {
      onChange(patch);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
