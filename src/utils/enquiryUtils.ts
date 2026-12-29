import type { CustomerEnquiryRecord, EnquiryStatus } from '../types';

export const ENQUIRY_STATUSES: readonly EnquiryStatus[] = [
  'NEW',
  'CONTACTED',
  'FOLLOW-UP',
  'CONVERTED',
  'CLOSED',
] as const;

const ENQUIRY_STATUS_SET = new Set<string>(ENQUIRY_STATUSES);

export function normalizeEnquiryStatus(raw: unknown): EnquiryStatus {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-');
  if (ENQUIRY_STATUS_SET.has(s)) {
    return s as EnquiryStatus;
  }
  return 'NEW';
}

export function normalizeEnquiryRecord(raw: unknown): CustomerEnquiryRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const enquiryId = String(r.Enquiry_ID ?? r.enquiryId ?? r.enquiry_id ?? '').trim();
  if (!enquiryId) return null;

  const customerName = String(r.Customer_Name ?? r.customerName ?? r.customer_name ?? '').trim();
  const businessName = String(r.Business_Name ?? r.businessName ?? r.business_name ?? '').trim();
  const email = String(r.Email ?? r.email ?? '').trim().toLowerCase();
  const mobile = String(r.Mobile ?? r.mobile ?? '').trim();
  const requirement = String(r.Requirement ?? r.requirement ?? r.product ?? '').trim();
  const message = String(r.Message ?? r.message ?? '').trim();
  const status = normalizeEnquiryStatus(r.Status ?? r.status);
  const dateRaw = String(r.Date ?? r.date ?? '').trim();
  const date = dateRaw || new Date().toISOString();
  const updatedAt = String(r.Updated_At ?? r.updatedAt ?? '').trim();

  return {
    Enquiry_ID: enquiryId,
    Customer_Name: customerName || 'Customer',
    ...(businessName ? { Business_Name: businessName } : {}),
    Email: email,
    Mobile: mobile,
    Requirement: requirement,
    Message: message,
    Status: status,
    Date: date,
    ...(updatedAt ? { Updated_At: updatedAt } : {}),
  };
}

export function sortEnquiriesNewestFirst(list: CustomerEnquiryRecord[]): CustomerEnquiryRecord[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(String(a.Date || ''));
    const tb = Date.parse(String(b.Date || ''));
    if (Number.isFinite(ta) && Number.isFinite(tb) && tb !== ta) {
      return tb - ta;
    }
    const cmp = String(b.Date || '').localeCompare(String(a.Date || ''));
    if (cmp !== 0) return cmp;
    return String(b.Enquiry_ID || '').localeCompare(String(a.Enquiry_ID || ''));
  });
}

export function normalizeEnquiryList(rawList: unknown): CustomerEnquiryRecord[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const normalized: CustomerEnquiryRecord[] = [];
  for (const item of rawList) {
    const rec = normalizeEnquiryRecord(item);
    if (!rec || seen.has(rec.Enquiry_ID)) continue;
    seen.add(rec.Enquiry_ID);
    normalized.push(rec);
  }
  return sortEnquiriesNewestFirst(normalized);
}
