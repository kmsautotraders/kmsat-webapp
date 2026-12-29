/**
 * Safe API client utilities for KMS AUTO TRADERS ERP.
 * Prevents "Unexpected token '<', <html> <h... is not valid JSON" errors by:
 * 1. Inspecting Content-Type headers before attempting JSON parsing.
 * 2. Detecting HTML responses (e.g. from reverse proxy errors, SPA fallbacks, or 502/503/404 HTML pages).
 * 3. Gracefully reporting human-readable error messages without JSON.parse SyntaxErrors.
 * 4. Normalizing API request URLs to ensure canonical '/api/' paths.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly isHtmlResponse: boolean;
  readonly responseText?: string;
  readonly url?: string;

  constructor(
    message: string,
    options: {
      status?: number;
      isHtmlResponse?: boolean;
      responseText?: string;
      url?: string;
    } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.isHtmlResponse = Boolean(options.isHtmlResponse);
    this.responseText = options.responseText;
    this.url = options.url;
  }
}

/**
 * Safely parse a fetch Response as JSON.
 * Inspects Content-Type and response text to detect HTML or non-JSON payloads.
 */
export async function parseSafeJson<T = unknown>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  // Detect HTML response payloads
  const isHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    (contentType.includes('text/plain') && trimmed.startsWith('<'));

  if (isHtml) {
    let cleanUrl = '';
    try {
      cleanUrl = res.url ? new URL(res.url).pathname : '';
    } catch {
      cleanUrl = res.url || '';
    }

    let errorDetail = '';
    if (res.status === 404) {
      errorDetail = `API endpoint not found (HTTP 404${cleanUrl ? ` on ${cleanUrl}` : ''}). The server returned an HTML document instead of JSON.`;
    } else if (res.status === 401 || res.status === 403) {
      errorDetail = `Authentication required (HTTP ${res.status}). Server returned an HTML page.`;
    } else if (res.status === 502 || res.status === 503 || res.status === 504) {
      errorDetail = `Server gateway or network timeout (HTTP ${res.status}). The server returned an HTML error page.`;
    } else if (res.status >= 500) {
      errorDetail = `Server error (HTTP ${res.status}). Expected JSON response but received HTML.`;
    } else {
      errorDetail = `Server returned an unexpected HTML document instead of JSON (HTTP ${res.status}${cleanUrl ? ` on ${cleanUrl}` : ''}).`;
    }

    throw new ApiError(errorDetail, {
      status: res.status,
      isHtmlResponse: true,
      responseText: trimmed.slice(0, 300),
      url: cleanUrl,
    });
  }

  if (!trimmed) {
    // Empty body
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch (parseErr) {
    throw new ApiError(
      `Invalid JSON received from server (HTTP ${res.status}): ${(parseErr as Error).message}`,
      {
        status: res.status,
        isHtmlResponse: false,
        responseText: trimmed.slice(0, 300),
      }
    );
  }
}

/**
 * Fetch wrapper that ensures canonical '/api/' URL, sets Accept header, and safely parses JSON.
 */
export async function safeFetchJson<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  let targetUrl = url;
  if (targetUrl.startsWith('api/')) {
    targetUrl = `/${targetUrl}`;
  }

  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const res = await fetch(targetUrl, {
    ...init,
    headers,
  });

  const data = await parseSafeJson<T>(res);
  return {
    ok: res.ok,
    status: res.status,
    data,
  };
}
