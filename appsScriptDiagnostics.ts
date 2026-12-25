export type AppsScriptFailureCategory =
  | 'MISSING_HANDLER'
  | 'HTML_RESPONSE'
  | 'GOOGLE_AUTH_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'INVALID_DEPLOYMENT_URL'
  | 'GOOGLE_REDIRECT_FAILURE'
  | 'INVALID_JSON'
  | 'NETWORK_TIMEOUT'
  | 'HTTP_ERROR'
  | 'UNKNOWN_ERROR';

export interface AppsScriptDiagnosticDetails {
  category: AppsScriptFailureCategory;
  httpStatus?: number;
  contentType?: string;
  finalUrl?: string;
  htmlTitle?: string;
  retryable: boolean;
  remediationSteps: string[];
}

export class AppsScriptDiagnosticError extends Error {
  readonly category: AppsScriptFailureCategory;
  readonly httpStatus?: number;
  readonly contentType?: string;
  readonly finalUrl?: string;
  readonly htmlTitle?: string;
  readonly retryable: boolean;
  readonly remediationSteps: string[];

  constructor(message: string, details: AppsScriptDiagnosticDetails) {
    super(message);
    this.name = 'AppsScriptDiagnosticError';
    this.category = details.category;
    this.httpStatus = details.httpStatus;
    this.contentType = details.contentType;
    this.finalUrl = details.finalUrl;
    this.htmlTitle = details.htmlTitle;
    this.retryable = details.retryable;
    this.remediationSteps = details.remediationSteps;
  }
}

export const READ_ONLY_APPS_SCRIPT_ACTIONS = new Set<string>([
  'health',
  'ping',
  'testConnection',
  'diagnostics',
  'status',
  'version',
  'authStatus',
  'products',
  'getProducts',
  'getAllProducts',
  'product',
  'getProduct',
  'productDetails',
  'getProductDetails',
  'getProductBySku',
  'categories',
  'getCategories',
  'getProductCategories',
  'images',
  'productImages',
  'getProductImages',
  'search',
  'getCustomerProducts',
  'getMechanicProducts',
  'getOwnerDashboard',
  'getOwnerProducts',
  'getPurchases',
  'getSales',
  'getStockMovements',
  'getUsers',
  'getSettings',
  'getOrders',
  'getCustomerLedger',
  'getMechanicLedger',
  'productImage',
]);

export function isReadOnlyAppsScriptAction(action: unknown): boolean {
  return READ_ONLY_APPS_SCRIPT_ACTIONS.has(String(action || '').trim());
}

function extractHtmlTitle(rawText: string): string {
  const match = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match?.[1]?.trim() || '';
}

export function classifyAppsScriptThrownError(
  err: unknown,
  timeoutMs: number
): AppsScriptDiagnosticError {
  if (err instanceof AppsScriptDiagnosticError) {
    return err;
  }

  const msg = err instanceof Error ? err.message : String(err || 'Unknown network error');
  const lower = msg.toLowerCase();
  const name = err instanceof Error ? err.name : '';

  if (
    name === 'AbortError' ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('und_err_connect_timeout') ||
    lower.includes('deadline_exceeded')
  ) {
    return new AppsScriptDiagnosticError(
      `Google Apps Script network timeout after ${Math.round(timeoutMs / 1000)}s.`,
      {
        category: 'NETWORK_TIMEOUT',
        retryable: true,
        remediationSteps: [
          'Verify internet connectivity and retry the request.',
          'Ensure Code.gs v4.1 batch reads and pagination are deployed in Apps Script.',
        ],
      }
    );
  }

  if (
    lower.includes('redirect') ||
    lower.includes('err_too_many_redirects') ||
    lower.includes('max redirect')
  ) {
    return new AppsScriptDiagnosticError(
      `Google Apps Script redirect failure: ${msg}`,
      {
        category: 'GOOGLE_REDIRECT_FAILURE',
        retryable: true,
        remediationSteps: [
          'Verify the /exec URL is exact and not pointing to a broken /dev or login-protected link.',
          'Set Apps Script Web App access to "Who has access: Anyone" and "Execute as: Me".',
        ],
      }
    );
  }

  if (
    lower.includes('invalid url') ||
    lower.includes('enotfound') ||
    lower.includes('err_invalid_url')
  ) {
    return new AppsScriptDiagnosticError(
      `Invalid Google Apps Script deployment URL or unreachable host (${msg}).`,
      {
        category: 'INVALID_DEPLOYMENT_URL',
        retryable: false,
        remediationSteps: [
          'Check that the URL matches https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec.',
        ],
      }
    );
  }

  if (
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch failed') ||
    lower.includes('socket hang up') ||
    lower.includes('network')
  ) {
    return new AppsScriptDiagnosticError(
      `Temporary network error reaching Google Apps Script: ${msg}`,
      {
        category: 'NETWORK_TIMEOUT',
        retryable: true,
        remediationSteps: ['Retry the connection test in a few seconds.'],
      }
    );
  }

  return new AppsScriptDiagnosticError(msg, {
    category: 'UNKNOWN_ERROR',
    retryable: false,
    remediationSteps: ['Inspect the Google Apps Script deployment settings and Executions log.'],
  });
}

export function classifyAppsScriptHttpResponse<T extends Record<string, unknown>>(params: {
  status: number;
  contentType: string;
  bodyText: string;
  finalUrl?: string;
}): T & { ok?: boolean; success?: boolean; error?: string; message?: string; version?: string } {
  const { status, contentType, bodyText, finalUrl = '' } = params;
  const ctLower = String(contentType || '').toLowerCase();
  const trimmed = String(bodyText || '').trim();
  const lower = trimmed.toLowerCase();
  const finalUrlLower = String(finalUrl || '').toLowerCase();
  const htmlTitle = extractHtmlTitle(trimmed);

  if (!trimmed) {
    throw new AppsScriptDiagnosticError(
      `Google Apps Script returned an empty response (HTTP ${status}).`,
      {
        category: status >= 500 ? 'NETWORK_TIMEOUT' : 'INVALID_JSON',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: status >= 500 || status === 429,
        remediationSteps: [
          'Confirm Code.gs ends with jsonResponse() returning ContentService.createTextOutput(...).',
          'Deploy a New version in Apps Script.',
        ],
      }
    );
  }

  const isExplicit3xxRedirect = status >= 300 && status < 400;
  if (isExplicit3xxRedirect) {
    throw new AppsScriptDiagnosticError(
      `Google Apps Script redirect failure (HTTP ${status}${finalUrl ? ` -> ${finalUrl}` : ''}).`,
      {
        category: 'GOOGLE_REDIRECT_FAILURE',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: true,
        remediationSteps: [
          'Follow redirects from script.google.com to script.googleusercontent.com and retry.',
          'Ensure Web App access is set to "Who has access: Anyone".',
        ],
      }
    );
  }

  const isJsonContentType =
    ctLower.includes('application/json') || ctLower.includes('+json');
  const isHtmlPayload =
    ctLower.includes('text/html') ||
    trimmed.startsWith('<!') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<');

  if (!isJsonContentType || isHtmlPayload) {
    if (
      finalUrlLower.includes('accounts.google.com') ||
      lower.includes('accounts.google.com') ||
      lower.includes('servicelogin') ||
      lower.includes('sign in - google accounts')
    ) {
      throw new AppsScriptDiagnosticError(
        'Google Apps Script redirected to a Google sign-in page instead of returning JSON. Set "Execute as: Me" and "Who has access: Anyone", then redeploy.',
        {
          category: 'GOOGLE_AUTH_REQUIRED',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'Open Apps Script -> Deploy -> Manage deployments -> Edit.',
            'Set "Execute as: Me" and "Who has access: Anyone".',
            'Click Deploy.',
          ],
        }
      );
    }

    if (
      status === 401 ||
      status === 403 ||
      lower.includes('permission denied') ||
      lower.includes('you need permission') ||
      lower.includes('you do not have permission') ||
      lower.includes('authorization is required') ||
      lower.includes('script has not been authorized') ||
      lower.includes('access denied')
    ) {
      throw new AppsScriptDiagnosticError(
        `Google Apps Script permission denied (HTTP ${status}). Authorize the script permissions and ensure Web App access is set to "Anyone".`,
        {
          category: 'PERMISSION_DENIED',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'In Apps Script Editor, run setupSheets() once and grant Google Sheets & Drive permissions.',
            'In Deploy > Manage deployments > Edit, set "Execute as: Me" and "Who has access: Anyone".',
          ],
        }
      );
    }

    if (
      (lower.includes('script function not found') &&
        (lower.includes('doget') || lower.includes('dopost'))) ||
      lower.includes('script function not found: doget') ||
      lower.includes('script function not found: dopost') ||
      lower.includes('missing the required handler')
    ) {
      throw new AppsScriptDiagnosticError(
        'Your Google Apps Script deployment is missing the required handler (doGet/doPost). Verify and redeploy your Web App.',
        {
          category: 'MISSING_HANDLER',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'Copy the complete Code.gs (containing top-level doGet(e) and doPost(e)) into Extensions > Apps Script.',
            'Click Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.',
          ],
        }
      );
    }

    if (lower.includes('script function not found')) {
      throw new AppsScriptDiagnosticError(
        'Google Apps Script reported "Script function not found". Paste complete Code.gs, Save, and deploy a New version.',
        {
          category: 'MISSING_HANDLER',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'Copy complete Code.gs into Extensions > Apps Script, click Save, and deploy a New version.',
          ],
        }
      );
    }

    if (
      status === 404 ||
      lower.includes('page not found') ||
      lower.includes('sorry, unable to open the file') ||
      lower.includes('unknown deployment') ||
      htmlTitle.toLowerCase().includes('page not found')
    ) {
      throw new AppsScriptDiagnosticError(
        `Invalid Apps Script deployment URL or deleted deployment (HTTP ${status}${htmlTitle ? `: "${htmlTitle}"` : ''}). Verify your /exec URL.`,
        {
          category: 'INVALID_DEPLOYMENT_URL',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'Open Apps Script -> Deploy -> Manage deployments and copy the active Web App /exec URL.',
            'Save the active /exec URL in Owner Settings.',
          ],
        }
      );
    }

    if (lower.includes('deadline_exceeded') || lower.includes('exceeded maximum execution time')) {
      throw new AppsScriptDiagnosticError(
        'Google Apps Script execution timed out (DEADLINE_EXCEEDED). Ensure Code.gs v4.1 batch reads are deployed.',
        {
          category: 'NETWORK_TIMEOUT',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: true,
          remediationSteps: [
            'Deploy Code.gs v4.1 which includes single-pass reads, ScriptCache, and pagination.',
            'Retry the connection.',
          ],
        }
      );
    }

    if (isHtmlPayload) {
      throw new AppsScriptDiagnosticError(
        `Google Apps Script returned HTML (${ctLower || 'text/html'}, HTTP ${status}${htmlTitle ? `: "${htmlTitle}"` : ''}) instead of JSON. Your live deployment is serving an HTML page or outdated script instead of Code.gs v4.1 JSON handlers.`,
        {
          category: 'HTML_RESPONSE',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          htmlTitle,
          retryable: false,
          remediationSteps: [
            'Copy the complete Code.gs from Owner Portal -> Setup Code (or "Copy Code.gs").',
            'In your Google Sheet open Extensions -> Apps Script, replace all code in Code.gs, and click Save.',
            'Click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy (Execute as: Me, Who has access: Anyone).',
          ],
        }
      );
    }

    throw new AppsScriptDiagnosticError(
      `Google Apps Script returned unexpected Content-Type "${ctLower || 'unknown'}" (HTTP ${status}) instead of application/json.`,
      {
        category: 'INVALID_JSON',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: status >= 500 || status === 429,
        remediationSteps: [
          'Verify Code.gs uses ContentService.createTextOutput(JSON.stringify(...)).setMimeType(ContentService.MimeType.JSON).',
        ],
      }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new AppsScriptDiagnosticError(
      `Google Apps Script returned invalid JSON (HTTP ${status}, Content-Type: ${ctLower}).`,
      {
        category: 'INVALID_JSON',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: false,
        remediationSteps: ['Inspect Code.gs to ensure responses use JSON.stringify(payload).'],
      }
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppsScriptDiagnosticError(
      `Google Apps Script returned unexpected non-object JSON payload (HTTP ${status}).`,
      {
        category: 'INVALID_JSON',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: false,
        remediationSteps: ['Verify Code.gs jsonResponse() returns a JSON object.'],
      }
    );
  }

  const record = parsed as T & {
    ok?: boolean;
    success?: boolean;
    error?: string;
    message?: string;
    version?: string;
  };

  if (status < 200 || status >= 300) {
    if (status === 401 || status === 403) {
      throw new AppsScriptDiagnosticError(
        record.error || record.message || `Google Apps Script permission denied (HTTP ${status}).`,
        {
          category: 'PERMISSION_DENIED',
          httpStatus: status,
          contentType: ctLower,
          finalUrl,
          retryable: false,
          remediationSteps: ['Authorize the Apps Script deployment permissions and set access to "Anyone".'],
        }
      );
    }
    throw new AppsScriptDiagnosticError(
      record.error || record.message || `Google Apps Script failed with HTTP ${status}.`,
      {
        category: status >= 500 || status === 429 ? 'NETWORK_TIMEOUT' : 'HTTP_ERROR',
        httpStatus: status,
        contentType: ctLower,
        finalUrl,
        retryable: status >= 500 || status === 429,
        remediationSteps: ['Check Apps Script execution logs and retry.'],
      }
    );
  }

  return record;
}

export async function executeAppsScriptFetchWithRetry<T extends Record<string, unknown>>(opts: {
  url: string;
  init: RequestInit;
  timeoutMs: number;
  allowRetry: boolean;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<T & { ok?: boolean; success?: boolean; error?: string; message?: string; version?: string }> {
  const fetchFn = opts.fetchImpl || fetch;
  const maxAttempts = opts.allowRetry ? Math.max(1, (opts.maxRetries ?? 2) + 1) : 1;
  const baseDelay = opts.retryDelayMs ?? 300;
  let lastErr: AppsScriptDiagnosticError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    try {
      const resp = await fetchFn(opts.url, {
        ...opts.init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(opts.init.headers || {}),
        },
        redirect: 'follow',
      });
      const contentType = resp.headers.get('content-type') || '';
      const rawText = await resp.text();
      return classifyAppsScriptHttpResponse<T>({
        status: resp.status,
        contentType,
        bodyText: rawText,
        finalUrl: resp.url || opts.url,
      });
    } catch (err) {
      const classified = classifyAppsScriptThrownError(err, opts.timeoutMs);
      lastErr = classified;
      if (attempt < maxAttempts && opts.allowRetry && classified.retryable) {
        await new Promise((r) => setTimeout(r, baseDelay * attempt));
        continue;
      }
      throw classified;
    } finally {
      clearTimeout(timer);
    }
  }

  throw (
    lastErr ||
    new AppsScriptDiagnosticError('Google Apps Script request failed.', {
      category: 'UNKNOWN_ERROR',
      retryable: false,
      remediationSteps: ['Verify your Apps Script deployment URL and retry.'],
    })
  );
}
