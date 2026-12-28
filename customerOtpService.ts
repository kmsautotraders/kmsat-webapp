import crypto from 'crypto';

export interface CustomerOtpChallenge {
  challengeId: string;
  phoneNormalized: string;
  otpHash: string;
  otpSalt: string;
  expiresAt: number;
  createdAt: number;
  resendAvailableAt: number;
  attempts: number;
  maxAttempts: number;
  locked: boolean;
  consumedAt?: number;
  isNewCustomer: boolean;
  matchedUserId?: string;
}

export interface ExternalChannelDeliveryStatus {
  enabled: boolean;
  status: 'SENT' | 'NOT_CONFIGURED' | 'FAILED' | 'DISABLED';
  providerMessageId?: string;
  error?: string;
  attemptedAt?: string;
}

export interface OwnerNotificationRecord {
  notificationId: string;
  type: 'NEW_CUSTOMER_REGISTRATION';
  title: string;
  message: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  registeredAt: string;
  read: boolean;
  readAt?: string;
  externalDelivery: {
    whatsapp: ExternalChannelDeliveryStatus;
    sms: ExternalChannelDeliveryStatus;
  };
}

export interface OwnerNotificationPrefsInput {
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  ownerMobileNumber: string;
  updatedAt?: string;
  updatedBy?: string;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function normalizeIndianMobile(raw: unknown): string {
  const text = String(raw ?? '')
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .trim()
    .replace(/^'+/, '');
  if (!text) return '';
  const digits = text.replace(/\D/g, '');
  let candidate = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    candidate = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    candidate = digits.slice(1);
  }
  return /^[6-9]\d{9}$/.test(candidate) ? candidate : '';
}

export function formatE164IndianMobile(mobile10: string): string {
  const clean = normalizeIndianMobile(mobile10);
  return clean ? `+91${clean}` : '';
}

export function sanitizeOptionalEmail(raw: unknown): { ok: true; email: string } | { ok: false; error: string } {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (!cleaned) return { ok: true, email: '' };
  if (cleaned.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  return { ok: true, email: cleaned };
}

export function sanitizeOptionalAddress(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(
  secret: string,
  salt: string,
  phoneNormalized: string,
  otp: string
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`kms-otp:${salt}:${phoneNormalized}:${otp}`, 'utf8')
    .digest('hex');
}

export function verifyOtpHash(
  secret: string,
  salt: string,
  phoneNormalized: string,
  otpInput: string,
  expectedHash: string
): boolean {
  if (!salt || !expectedHash || !/^\d{6}$/.test(otpInput)) return false;
  const computedHex = hashOtpCode(secret, salt, phoneNormalized, otpInput);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface WhatsAppOtpProviderDiagnostics {
  configured: boolean;
  provider: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  apiVersion: string;
  templateLang: string;
  authButtonEnabled: boolean;
  missingVariables: string[];
  configError: string | null;
  envChecks: {
    accessTokenSet: boolean;
    phoneNumberIdSet: boolean;
    otpTemplateNameSet: boolean;
    webhookUrlSet: boolean;
    webhookUrlValid: boolean;
  };
}

export function getWhatsAppOtpProviderDiagnostics(): WhatsAppOtpProviderDiagnostics {
  return {
    configured: false,
    provider: null,
    apiVersion: 'manual',
    templateLang: 'en',
    authButtonEnabled: false,
    missingVariables: [],
    configError: null,
    envChecks: {
      accessTokenSet: false,
      phoneNumberIdSet: false,
      otpTemplateNameSet: false,
      webhookUrlSet: false,
      webhookUrlValid: false,
    },
  };
}

export function getExternalMessagingConfigStatus(): {
  whatsappConfigured: boolean;
  whatsappOtpConfigured: boolean;
  whatsappOtpProvider: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  smsConfigured: boolean;
  whatsappProvider: 'META_CLOUD_API' | null;
  smsProvider: 'TWILIO' | 'WEBHOOK' | null;
} {
  const waToken = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const waPhoneId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const whatsappConfigured = Boolean(waToken && waPhoneId);
  const waOtpDiag = getWhatsAppOtpProviderDiagnostics();

  const smsProviderEnv = String(process.env.SMS_PROVIDER || '').trim().toUpperCase();
  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || '').trim();
  const webhookUrl = String(process.env.SMS_WEBHOOK_URL || '').trim();

  const twilioReady = Boolean(twilioSid && twilioToken && twilioFrom);
  const webhookReady = Boolean(webhookUrl);

  let smsProvider: 'TWILIO' | 'WEBHOOK' | null = null;
  if (smsProviderEnv === 'WEBHOOK' && webhookReady) {
    smsProvider = 'WEBHOOK';
  } else if (twilioReady) {
    smsProvider = 'TWILIO';
  } else if (webhookReady) {
    smsProvider = 'WEBHOOK';
  }

  return {
    whatsappConfigured,
    whatsappOtpConfigured: waOtpDiag.configured,
    whatsappOtpProvider: waOtpDiag.provider,
    smsConfigured: Boolean(smsProvider),
    whatsappProvider: whatsappConfigured ? 'META_CLOUD_API' : null,
    smsProvider,
  };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

function resolveProviderEndpoint(rawUrl: string, allowHttpInNonProd: boolean): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      if (process.env.NODE_ENV === 'production' && isPrivateOrLocalHostname(parsed.hostname)) {
        return null;
      }
      return parsed.toString().replace(/\/+$/, '');
    }
    if (
      allowHttpInNonProd &&
      process.env.NODE_ENV !== 'production' &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return parsed.toString().replace(/\/+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

async function sendViaTwilioSms(toMobile10: string, messageBody: string): Promise<{
  ok: true;
  providerMessageId: string;
} | {
  ok: false;
  error: string;
}> {
  const sid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = String(process.env.TWILIO_FROM_NUMBER || '').trim();
  if (!sid || !authToken || !from) {
    return { ok: false, error: 'Twilio SMS credentials are not configured.' };
  }
  const baseOverride = String(process.env.TWILIO_API_BASE_URL || '').trim();
  const baseUrl = baseOverride
    ? resolveProviderEndpoint(baseOverride, true)
    : 'https://api.twilio.com';
  if (!baseUrl) {
    return { ok: false, error: 'Invalid TWILIO_API_BASE_URL configuration.' };
  }

  const endpoint = `${baseUrl}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const form = new URLSearchParams({
    To: formatE164IndianMobile(toMobile10),
    From: from,
    Body: messageBody,
  });

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: { sid?: string; message?: string; error_message?: string } = {};
    try {
      parsed = JSON.parse(text) as { sid?: string; message?: string; error_message?: string };
    } catch {
      // Ignore non-JSON body
    }
    if (!res.ok) {
      return {
        ok: false,
        error: parsed.message || parsed.error_message || `Twilio returned HTTP ${res.status}`,
      };
    }
    if (!parsed.sid) {
      return { ok: false, error: 'Twilio response missing message SID confirmation.' };
    }
    return { ok: true, providerMessageId: String(parsed.sid) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Twilio request failed' };
  }
}

async function sendViaSmsWebhook(
  toMobile10: string,
  messageBody: string,
  kind: 'OTP' | 'OWNER_ALERT'
): Promise<{
  ok: true;
  providerMessageId: string;
} | {
  ok: false;
  error: string;
}> {
  const rawUrl = String(process.env.SMS_WEBHOOK_URL || '').trim();
  const safeUrl = resolveProviderEndpoint(rawUrl, true);
  if (!safeUrl) {
    return { ok: false, error: 'SMS webhook URL is missing or invalid.' };
  }
  const token = String(process.env.SMS_WEBHOOK_TOKEN || '').trim();
  try {
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        to: formatE164IndianMobile(toMobile10),
        mobile: toMobile10,
        message: messageBody,
        kind,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: { ok?: boolean; messageId?: string; id?: string; error?: string } = {};
    try {
      parsed = JSON.parse(text) as { ok?: boolean; messageId?: string; id?: string; error?: string };
    } catch {
      // Ignore
    }
    if (!res.ok || parsed.ok === false) {
      return { ok: false, error: parsed.error || `SMS provider returned HTTP ${res.status}` };
    }
    const providerMessageId = String(parsed.messageId || parsed.id || '').trim();
    if (!providerMessageId) {
      return { ok: false, error: 'SMS provider did not return a delivery message ID.' };
    }
    return { ok: true, providerMessageId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SMS webhook request failed' };
  }
}

async function sendViaWhatsAppCloudApi(opts: {
  toMobile10: string;
  templateName?: string;
  templateParams?: string[];
  includeAuthCopyCodeButton?: boolean;
  textBody: string;
}): Promise<{
  ok: true;
  providerMessageId: string;
} | {
  ok: false;
  error: string;
}> {
  const token = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  if (!token || !phoneNumberId) {
    return { ok: false, error: 'WhatsApp Business Cloud API credentials are not configured.' };
  }
  const version = String(process.env.WHATSAPP_API_VERSION || 'v20.0').trim() || 'v20.0';
  const baseOverride = String(process.env.WHATSAPP_API_BASE_URL || '').trim();
  const baseUrl = baseOverride
    ? resolveProviderEndpoint(baseOverride, true)
    : 'https://graph.facebook.com';
  if (!baseUrl) {
    return { ok: false, error: 'Invalid WHATSAPP_API_BASE_URL configuration.' };
  }

  const recipientDigits = `91${normalizeIndianMobile(opts.toMobile10)}`;
  const endpoint = `${baseUrl}/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`;
  const templateName = String(opts.templateName || '').trim();
  const langCode = String(process.env.WHATSAPP_TEMPLATE_LANG || 'en').trim() || 'en';

  const templateComponents: Array<Record<string, unknown>> = [];
  if (opts.templateParams && opts.templateParams.length > 0) {
    templateComponents.push({
      type: 'body',
      parameters: opts.templateParams.map((text) => ({ type: 'text', text })),
    });
    if (opts.includeAuthCopyCodeButton) {
      templateComponents.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: opts.templateParams[0] }],
      });
    }
  }

  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to: recipientDigits,
        type: 'template',
        template: {
          name: templateName,
          language: { code: langCode },
          components: templateComponents,
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: opts.textBody,
        },
      };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number; error_subcode?: number };
    } = {};
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      // Ignore
    }
    if (!res.ok) {
      const code = parsed.error?.code;
      const metaMsg = parsed.error?.message || `WhatsApp Cloud API returned HTTP ${res.status}`;
      let friendly = metaMsg;
      if (res.status === 401 || code === 190) {
        friendly =
          'WhatsApp Access Token is invalid or expired (Meta code 190). Update WHATSAPP_ACCESS_TOKEN with a valid System User token.';
      } else if (code === 132000 || code === 132001 || code === 132005 || code === 132012 || code === 132015) {
        friendly = `WhatsApp OTP template "${templateName}" was rejected by Meta (code ${code}). Verify WHATSAPP_OTP_TEMPLATE_NAME, WHATSAPP_TEMPLATE_LANG (${langCode}), and WHATSAPP_OTP_AUTH_BUTTON=${String(Boolean(opts.includeAuthCopyCodeButton))}. Details: ${metaMsg}`;
      } else if (code === 131030) {
        friendly =
          'Recipient phone number is not in the Meta WhatsApp Sandbox / Allowed Recipient List (Meta code 131030).';
      } else if (code === 133010) {
        friendly =
          'WHATSAPP_PHONE_NUMBER_ID is not registered with Meta WhatsApp Cloud API (Meta code 133010).';
      } else if (code === 100) {
        friendly = `Invalid WhatsApp Cloud API parameter or Phone Number ID (Meta code 100): ${metaMsg}`;
      }
      return {
        ok: false,
        error: friendly,
      };
    }
    const msgId = String(parsed.messages?.[0]?.id || '').trim();
    if (!msgId) {
      return { ok: false, error: 'WhatsApp API response missing message ID confirmation.' };
    }
    return { ok: true, providerMessageId: msgId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'WhatsApp Cloud API request failed' };
  }
}

async function sendViaWhatsAppWebhook(opts: {
  toMobile10: string;
  otp: string;
  expiresMinutes: number;
}): Promise<{
  ok: true;
  providerMessageId: string;
} | {
  ok: false;
  error: string;
}> {
  const rawUrl = String(process.env.WHATSAPP_OTP_WEBHOOK_URL || '').trim();
  const safeUrl = resolveProviderEndpoint(rawUrl, true);
  if (!safeUrl) {
    return { ok: false, error: 'WHATSAPP_OTP_WEBHOOK_URL is missing or must use HTTPS.' };
  }
  const token = String(process.env.WHATSAPP_OTP_WEBHOOK_TOKEN || '').trim();
  try {
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        channel: 'WHATSAPP',
        to: formatE164IndianMobile(opts.toMobile10),
        mobile: opts.toMobile10,
        otp: opts.otp,
        expiresMinutes: opts.expiresMinutes,
        brand: 'KMS AUTO TRADERS',
      }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: { ok?: boolean; messageId?: string; id?: string; error?: string } = {};
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      // Ignore non-JSON body
    }
    if (!res.ok || parsed.ok === false) {
      return {
        ok: false,
        error: parsed.error || `WhatsApp OTP webhook returned HTTP ${res.status}`,
      };
    }
    const providerMessageId = String(parsed.messageId || parsed.id || '').trim();
    if (!providerMessageId) {
      return {
        ok: false,
        error: 'WhatsApp OTP webhook did not return a delivery message ID.',
      };
    }
    return { ok: true, providerMessageId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'WhatsApp OTP webhook request failed',
    };
  }
}

export async function dispatchWhatsAppOtpMessage(opts: {
  mobile10: string;
  otp: string;
  expiresMinutes: number;
}): Promise<{
  status: 'SENT' | 'NOT_CONFIGURED' | 'FAILED';
  provider: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  providerMessageId?: string;
  error?: string;
}> {
  const diag = getWhatsAppOtpProviderDiagnostics();
  if (!diag.configured || !diag.provider) {
    return {
      status: 'NOT_CONFIGURED',
      provider: null,
      error:
        diag.configError ||
        'WhatsApp OTP provider is not configured on the server. Set WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and WHATSAPP_OTP_TEMPLATE_NAME (or WHATSAPP_OTP_WEBHOOK_URL).',
    };
  }

  if (diag.provider === 'META_CLOUD_API') {
    const templateName = String(process.env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim();
    const messageBody = `KMS Auto Traders: Your WhatsApp verification OTP is ${opts.otp}. Valid for ${opts.expiresMinutes} minutes.`;
    const result = await sendViaWhatsAppCloudApi({
      toMobile10: opts.mobile10,
      templateName,
      templateParams: [opts.otp],
      includeAuthCopyCodeButton: diag.authButtonEnabled,
      textBody: messageBody,
    });
    if (result.ok) {
      return {
        status: 'SENT',
        provider: 'META_CLOUD_API',
        providerMessageId: result.providerMessageId,
      };
    }
    return {
      status: 'FAILED',
      provider: 'META_CLOUD_API',
      error: result.error,
    };
  }

  const webhookResult = await sendViaWhatsAppWebhook({
    toMobile10: opts.mobile10,
    otp: opts.otp,
    expiresMinutes: opts.expiresMinutes,
  });
  if (webhookResult.ok) {
    return {
      status: 'SENT',
      provider: 'WHATSAPP_WEBHOOK',
      providerMessageId: webhookResult.providerMessageId,
    };
  }
  return {
    status: 'FAILED',
    provider: 'WHATSAPP_WEBHOOK',
    error: webhookResult.error,
  };
}

export async function dispatchCustomerOtpMessage(opts: {
  mobile10: string;
  otp: string;
  expiresMinutes: number;
}): Promise<{
  status: 'SENT' | 'NOT_CONFIGURED' | 'FAILED';
  channel: 'SMS' | 'WHATSAPP' | 'NONE';
  providerMessageId?: string;
  error?: string;
}> {
  const cfg = getExternalMessagingConfigStatus();
  const messageBody = `KMS Auto Traders: Your verification OTP is ${opts.otp}. Valid for ${opts.expiresMinutes} minutes. Do not share this code.`;

  if (cfg.smsConfigured) {
    const result =
      cfg.smsProvider === 'TWILIO'
        ? await sendViaTwilioSms(opts.mobile10, messageBody)
        : await sendViaSmsWebhook(opts.mobile10, messageBody, 'OTP');
    if (result.ok) {
      return { status: 'SENT', channel: 'SMS', providerMessageId: result.providerMessageId };
    }
    return { status: 'FAILED', channel: 'SMS', error: result.error };
  }

  const waResult = await dispatchWhatsAppOtpMessage(opts);
  if (waResult.status === 'SENT') {
    return { status: 'SENT', channel: 'WHATSAPP', providerMessageId: waResult.providerMessageId };
  }
  if (waResult.status === 'FAILED') {
    return { status: 'FAILED', channel: 'WHATSAPP', error: waResult.error };
  }

  return {
    status: 'NOT_CONFIGURED',
    channel: 'NONE',
    error: 'Official SMS or WhatsApp OTP provider credentials are not configured.',
  };
}

export async function dispatchOwnerNewCustomerAlerts(opts: {
  prefs: OwnerNotificationPrefsInput;
  customer: {
    customerCode: string;
    fullName: string;
    phone: string;
    email?: string;
    registeredAt: string;
  };
}): Promise<{
  whatsapp: ExternalChannelDeliveryStatus;
  sms: ExternalChannelDeliveryStatus;
}> {
  const attemptedAt = new Date().toISOString();
  const ownerMobile10 = normalizeIndianMobile(opts.prefs.ownerMobileNumber);
  const cfg = getExternalMessagingConfigStatus();

  const regDateReadable = (() => {
    const d = new Date(opts.customer.registeredAt);
    return Number.isNaN(d.getTime())
      ? opts.customer.registeredAt
      : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  })();

  const alertText = [
    'KMS AUTO TRADERS — New Customer Registered',
    `Customer ID: ${opts.customer.customerCode}`,
    `Name: ${opts.customer.fullName}`,
    `Mobile: ${opts.customer.phone}`,
    ...(opts.customer.email ? [`Email: ${opts.customer.email}`] : []),
    `Registered At: ${regDateReadable}`,
  ].join('\n');

  let whatsapp: ExternalChannelDeliveryStatus;
  if (!opts.prefs.whatsappEnabled) {
    whatsapp = { enabled: false, status: 'DISABLED' };
  } else if (!cfg.whatsappConfigured) {
    whatsapp = {
      enabled: true,
      status: 'NOT_CONFIGURED',
      attemptedAt,
      error: 'WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured on the server.',
    };
  } else if (!ownerMobile10) {
    whatsapp = {
      enabled: true,
      status: 'FAILED',
      attemptedAt,
      error: 'Valid 10-digit Owner mobile number is required in notification settings.',
    };
  } else {
    const waRes = await sendViaWhatsAppCloudApi({
      toMobile10: ownerMobile10,
      templateName: String(process.env.WHATSAPP_TEMPLATE_NAME || '').trim() || undefined,
      templateParams: [
        opts.customer.fullName,
        opts.customer.phone,
        opts.customer.customerCode,
        regDateReadable,
      ],
      textBody: alertText,
    });
    whatsapp = waRes.ok
      ? {
          enabled: true,
          status: 'SENT',
          providerMessageId: waRes.providerMessageId,
          attemptedAt,
        }
      : {
          enabled: true,
          status: 'FAILED',
          error: waRes.error,
          attemptedAt,
        };
  }

  let sms: ExternalChannelDeliveryStatus;
  if (!opts.prefs.smsEnabled) {
    sms = { enabled: false, status: 'DISABLED' };
  } else if (!cfg.smsConfigured) {
    sms = {
      enabled: true,
      status: 'NOT_CONFIGURED',
      attemptedAt,
      error: 'Official SMS provider credentials (TWILIO_* or SMS_WEBHOOK_URL) are not configured on the server.',
    };
  } else if (!ownerMobile10) {
    sms = {
      enabled: true,
      status: 'FAILED',
      attemptedAt,
      error: 'Valid 10-digit Owner mobile number is required in notification settings.',
    };
  } else {
    const smsRes =
      cfg.smsProvider === 'TWILIO'
        ? await sendViaTwilioSms(ownerMobile10, alertText)
        : await sendViaSmsWebhook(ownerMobile10, alertText, 'OWNER_ALERT');
    sms = smsRes.ok
      ? {
          enabled: true,
          status: 'SENT',
          providerMessageId: smsRes.providerMessageId,
          attemptedAt,
        }
      : {
          enabled: true,
          status: 'FAILED',
          error: smsRes.error,
          attemptedAt,
        };
  }

  return { whatsapp, sms };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = raw && FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface CustomerExportRow {
  Customer_Code: string;
  Full_Name: string;
  Phone: string;
  Phone_Verified?: boolean;
  Email?: string;
  Address?: string;
  Vehicle_Model?: string;
  Active: boolean;
  Created_At: string;
  Last_Login_At?: string;
  ordersCount: number;
  totalSpend: number;
}

export function buildCustomersCsv(rows: readonly CustomerExportRow[]): string {
  const headers = [
    'Customer_ID',
    'Customer_Name',
    'Verified_Mobile',
    'Email',
    'Address',
    'Vehicle_Model',
    'Account_Status',
    'Registration_DateTime',
    'Last_Login_DateTime',
    'Total_Invoices',
    'Total_Spend_INR',
    'Mobile_Verification_Status',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        escapeCsvCell(r.Customer_Code),
        escapeCsvCell(r.Full_Name),
        escapeCsvCell(r.Phone),
        escapeCsvCell(r.Email || ''),
        escapeCsvCell(r.Address || ''),
        escapeCsvCell(r.Vehicle_Model || ''),
        escapeCsvCell(r.Active ? 'ACTIVE' : 'INACTIVE'),
        escapeCsvCell(r.Created_At),
        escapeCsvCell(r.Last_Login_At || ''),
        String(Math.max(0, Math.trunc(r.ordersCount))),
        Number.isFinite(r.totalSpend) ? r.totalSpend.toFixed(2) : '0.00',
        escapeCsvCell(r.Phone_Verified ? 'VERIFIED' : 'UNVERIFIED'),
      ].join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
