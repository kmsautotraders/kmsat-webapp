export interface OwnerProductLike {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
  Zoho_Item_ID?: string;
}

export interface OwnerProductsQueryOptions {
  page?: unknown;
  limit?: unknown;
  q?: unknown;
  category?: unknown;
  photoFilter?: unknown;
  omitImages?: boolean;
}

export interface OwnerProductsPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalAll: number;
  totalPages: number;
  hasMore: boolean;
}

export interface PaginatedOwnerProductsResult<T extends OwnerProductLike> {
  products: T[];
  pagination: OwnerProductsPaginationMeta | null;
  categories: Array<{ name: string; count: number }>;
  counts: {
    all: number;
    withPhoto: number;
    missingPhoto: number;
  };
}

export function isAppsScriptTimeoutError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /timed out|timeout|aborterror|etimedout|econnreset|execution time budget exceeded/i.test(msg);
}

export function shouldFallbackToPublicAppsScriptProducts(opts: {
  hasOwnerToken: boolean;
  ownerAuthError: string;
  timedOut: boolean;
}): boolean {
  if (opts.timedOut) return false;
  if (!opts.hasOwnerToken) return false;
  if (!opts.ownerAuthError) return false;
  if (
    /unauthorized|expired|session|invalid.*token|authentication required|invalid username or password/i.test(
      opts.ownerAuthError
    )
  ) {
    return false;
  }
  return /invalid (api )?action|unknown action/i.test(opts.ownerAuthError);
}

export function paginateOwnerProducts<T extends OwnerProductLike>(
  allProducts: T[],
  options: OwnerProductsQueryOptions = {}
): PaginatedOwnerProductsResult<T> {
  const categoryCountsMap = new Map<string, { name: string; count: number }>();
  let withPhoto = 0;

  for (const p of allProducts) {
    const catName = String(p.Category || 'General').trim() || 'General';
    const catKey = catName.toLowerCase();
    const existingCat = categoryCountsMap.get(catKey);
    if (existingCat) {
      existingCat.count += 1;
    } else {
      categoryCountsMap.set(catKey, { name: catName, count: 1 });
    }
    if (p.Image_URL && p.Image_URL.trim()) {
      withPhoto += 1;
    }
  }

  const categories = Array.from(categoryCountsMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const counts = {
    all: allProducts.length,
    withPhoto,
    missingPhoto: allProducts.length - withPhoto,
  };

  const q = String(options.q || '').trim().toLowerCase();
  const categoryFilter = String(options.category || 'ALL').trim();
  const categoryFilterLower = categoryFilter.toLowerCase();
  const photoFilter = String(options.photoFilter || 'ALL').trim().toUpperCase();

  const filtered = allProducts.filter((p) => {
    if (
      categoryFilter &&
      categoryFilterLower !== 'all' &&
      (String(p.Category || 'General').trim() || 'General').toLowerCase() !== categoryFilterLower
    ) {
      return false;
    }
    const hasPhoto = Boolean(p.Image_URL && p.Image_URL.trim());
    if (photoFilter === 'NO_PHOTO' && hasPhoto) return false;
    if (photoFilter === 'HAS_PHOTO' && !hasPhoto) return false;
    if (!q) return true;
    return (
      String(p.Product_Name || '').toLowerCase().includes(q) ||
      String(p.SKU || '').toLowerCase().includes(q) ||
      String(p.Product_ID || '').toLowerCase().includes(q) ||
      String(p.Category || '').toLowerCase().includes(q)
    );
  });

  const hasExplicitPage = options.page !== undefined && String(options.page).trim() !== '';
  const hasExplicitLimit = options.limit !== undefined && String(options.limit).trim() !== '';
  const shouldPaginate = hasExplicitPage || hasExplicitLimit;

  let resultSlice = filtered;
  let pagination: OwnerProductsPaginationMeta | null = null;

  if (shouldPaginate) {
    const parsedLimit = Number(options.limit ?? 50);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(500, Math.floor(parsedLimit))
        : 50;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const parsedPage = Number(options.page ?? 1);
    const page =
      Number.isFinite(parsedPage) && parsedPage >= 1
        ? Math.min(totalPages, Math.floor(parsedPage))
        : 1;
    const startIdx = (page - 1) * limit;
    resultSlice = filtered.slice(startIdx, startIdx + limit);
    pagination = {
      page,
      limit,
      total,
      totalAll: allProducts.length,
      totalPages,
      hasMore: startIdx + resultSlice.length < total,
    };
  }

  const outputProducts = options.omitImages
    ? resultSlice.map((p) => ({ ...p, Image_URL: '' }))
    : resultSlice;

  return {
    products: outputProducts,
    pagination,
    categories,
    counts,
  };
}
