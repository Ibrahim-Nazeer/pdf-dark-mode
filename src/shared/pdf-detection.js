/**
 * Pure helpers for detecting inline PDF HTTP responses and building viewer URLs.
 */

export const PDF_EXTENSION_RE = /\.pdf$/i;

/**
 * Case-insensitive lookup for an HTTP header value.
 * @param {Array<{name?: string, value?: string}> | undefined} headers
 * @param {string} targetName
 * @returns {string}
 */
export function getHeaderValue(headers, targetName) {
  if (!Array.isArray(headers)) return "";
  const needle = targetName.toLowerCase();
  for (const header of headers) {
    if (header?.name && header.name.toLowerCase() === needle) {
      return header.value ?? "";
    }
  }
  return "";
}

/**
 * Returns true if Content-Disposition explicitly asks for an attachment download.
 * @param {Array<{name?: string, value?: string}> | undefined} headers
 * @returns {boolean}
 */
export function isAttachmentDisposition(headers) {
  const disposition = getHeaderValue(headers, "content-disposition").trim().toLowerCase();
  return disposition.startsWith("attachment") || disposition.includes("; attachment");
}

/**
 * Extracts normalized MIME type (without parameters) from Content-Type header.
 * @param {Array<{name?: string, value?: string}> | undefined} headers
 * @returns {string}
 */
export function getContentType(headers) {
  const raw = getHeaderValue(headers, "content-type");
  return raw.split(";")[0].trim().toLowerCase();
}

/**
 * Returns true when a URL's pathname ends in `.pdf`.
 * @param {string} rawUrl
 * @returns {boolean}
 */
export function hasPdfPathname(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return PDF_EXTENSION_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Determines whether a webRequest `onHeadersReceived` event is an inline PDF
 * main-frame GET navigation that should open in the extension viewer.
 * @param {{
 *   method?: string,
 *   type?: string,
 *   url?: string,
 *   statusCode?: number,
 *   responseHeaders?: Array<{name?: string, value?: string}>
 * }} details
 * @returns {boolean}
 */
export function isPdfResponse(details) {
  if (!details || details.method !== "GET" || details.type !== "main_frame") {
    return false;
  }
  if (typeof details.statusCode === "number" && (details.statusCode < 200 || details.statusCode >= 300)) {
    return false;
  }
  const url = details.url || "";
  if (!/^https?:\/\//i.test(url)) {
    return false;
  }
  if (isAttachmentDisposition(details.responseHeaders)) {
    return false;
  }

  const contentType = getContentType(details.responseHeaders);
  if (contentType === "application/pdf") {
    return true;
  }
  if (
    (contentType === "application/octet-stream" ||
      contentType === "binary/octet-stream" ||
      contentType === "") &&
    hasPdfPathname(url)
  ) {
    return true;
  }
  return false;
}

/**
 * Builds the extension viewer URL for a target PDF URL.
 * @param {string} viewerBaseUrl
 * @param {string} targetUrl
 * @returns {string}
 */
export function buildViewerUrl(viewerBaseUrl, targetUrl) {
  return `${viewerBaseUrl}?file=${encodeURIComponent(targetUrl)}`;
}

/**
 * Derives a clean display filename from a URL or fallback title.
 * @param {string} rawUrl
 * @returns {string}
 */
export function getDisplayFilename(rawUrl) {
  if (!rawUrl) return "Document.pdf";
  try {
    const parsed = new URL(rawUrl);
    const segment = parsed.pathname.split("/").filter(Boolean).pop();
    if (segment) {
      return decodeURIComponent(segment);
    }
    return parsed.hostname || "Document.pdf";
  } catch {
    return "Document.pdf";
  }
}
