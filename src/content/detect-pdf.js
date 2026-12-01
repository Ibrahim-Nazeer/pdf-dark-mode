(() => {
  if (window.top !== window) return;
  if (location.protocol === "chrome-extension:") return;

  let redirected = false;

  function maybeRedirect() {
    if (redirected) return;
    if (document.contentType !== "application/pdf") return;

    redirected = true;
    const targetUrl = location.href;

    chrome.runtime.sendMessage({ type: "SHOULD_INTERCEPT", url: targetUrl }, (response) => {
      if (chrome.runtime.lastError) return;
      if (response && response.intercept === false) return;

      const viewerUrl =
        chrome.runtime.getURL("viewer/viewer.html") +
        "?file=" +
        encodeURIComponent(targetUrl);
      window.location.replace(viewerUrl);
    });
  }

  maybeRedirect();
  if (!redirected && document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", maybeRedirect, { once: true });
  }
})();
