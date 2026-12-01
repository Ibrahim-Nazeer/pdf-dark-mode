import { loadPrefs, savePrefs, subscribePrefs } from "../shared/storage.js";

const darkModeToggle = document.getElementById("darkModeToggle");
const openLocalBtn = document.getElementById("openLocalBtn");
const fileAccessBox = document.getElementById("fileAccessBox");
const fileStatusText = document.getElementById("fileStatusText");
const fileInstructions = document.getElementById("fileInstructions");
const openExtSettingsBtn = document.getElementById("openExtSettingsBtn");

async function init() {
  const prefs = await loadPrefs();
  darkModeToggle.checked = prefs.darkMode;

  darkModeToggle.addEventListener("change", () => {
    savePrefs({ darkMode: darkModeToggle.checked });
  });

  subscribePrefs((changes) => {
    if (typeof changes.darkMode === "boolean") {
      darkModeToggle.checked = changes.darkMode;
    }
  });

  openLocalBtn.addEventListener("click", () => {
    chrome.tabs.create({
      url: chrome.runtime.getURL("viewer/viewer.html?picker=1"),
    });
    window.close();
  });

  if (chrome.extension?.isAllowedFileSchemeAccess) {
    chrome.extension.isAllowedFileSchemeAccess((allowed) => {
      fileAccessBox.hidden = false;
      if (allowed) {
        fileStatusText.textContent = "Local file:// PDF access is enabled";
        fileStatusText.className = "file-status ok";
      } else {
        fileStatusText.textContent = "Local file:// PDF access is disabled";
        fileStatusText.className = "file-status warn";
        fileInstructions.hidden = false;
        openExtSettingsBtn.hidden = false;
      }
    });
  }

  openExtSettingsBtn.addEventListener("click", () => {
    chrome.tabs.create({
      url: `chrome://extensions/?id=${chrome.runtime.id}`,
    });
    window.close();
  });
}

init();
