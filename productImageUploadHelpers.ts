import crypto from 'crypto';

export type SupportedProductImageExt = 'jpg' | 'png' | 'webp';
export type SupportedProductImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export type ValidatedProductImagePayload =
  | {
      ok: true;
      mimeType: SupportedProductImageMime;
      ext: SupportedProductImageExt;
      buffer: Buffer;
      base64Body: string;
    }
  | {
      ok: false;
      error: string;
    };

export function validateProductImageDataUrl(
  rawDataUrl: string,
  maxBytes = 5 * 1024 * 1024
): ValidatedProductImagePayload {
  const trimmed = String(rawDataUrl || '').trim();
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) {
    return { ok: false, error: 'Please select a valid JPG, JPEG, PNG, or WEBP image.' };
  }

  const header = trimmed.slice(0, commaIdx).trim();
  const base64Body = trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  const headerMatch = /^data:(image\/(?:jpeg|jpg|png|webp))(?:;[^;]+)*;base64$/i.exec(header);
  if (!headerMatch || !base64Body || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
    return { ok: false, error: 'Please select a valid JPG, JPEG, PNG, or WEBP image.' };
  }

  const rawMime = headerMatch[1].toLowerCase();
  const mimeType: SupportedProductImageMime =
    rawMime === 'image/png' ? 'image/png' : rawMime === 'image/webp' ? 'image/webp' : 'image/jpeg';

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    return { ok: false, error: 'Uploaded image file is empty.' };
  }
  if (buffer.length > maxBytes) {
    return { ok: false, error: 'Image must be smaller than 5 MB.' };
  }

  const isJpeg = mimeType === 'image/jpeg' && buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isPng =
    mimeType === 'image/png' &&
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    mimeType === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    return {
      ok: false,
      error: 'Invalid image file header. Please upload a valid JPG, JPEG, PNG, or WEBP image.',
    };
  }

  const ext: SupportedProductImageExt =
    mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';

  return { ok: true, mimeType, ext, buffer, base64Body };
}

export function sanitizeProductImageBaseId(rawProductId?: string): string {
  const clean = String(rawProductId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean;
}

export function buildProductImageFileName(opts: {
  productId?: string;
  ext: SupportedProductImageExt;
}): string {
  const safePid = sanitizeProductImageBaseId(opts.productId);
  if (safePid) {
    return `${safePid}.${opts.ext}`;
  }
  return `part-${crypto.randomUUID()}.${opts.ext}`;
}
