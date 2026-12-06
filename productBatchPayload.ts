export interface BatchPayloadFailure {
  ok: false;
  error: string;
  errorCode: string;
}

export interface BatchProductsSuccess<T extends object> {
  ok: true;
  products: T[];
  source: 'products' | 'items' | 'product' | 'productIds' | 'store_fallback';
}

export interface BatchProductIdsSuccess<T extends object> {
  ok: true;
  productIds: string[];
  products: T[];
  source: 'productIds' | 'products' | 'items' | 'product';
}

export interface ResolveBatchProductsOptions {
  allowStoreFallback?: boolean;
}

export function describePayloadValueType(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

export function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function readExactProductId(obj: Record<string, unknown>): { ok: true; id: string } | { ok: false; error: string } {
  const candidates = [obj.Product_ID, obj.product_id, obj.productId];
  for (const candidate of candidates) {
    if (candidate === undefined) continue;
    if (typeof candidate !== 'string') {
      return {
        ok: false,
        error: `Product_ID must be a non-empty string (received ${describePayloadValueType(candidate)}).`,
      };
    }
    const trimmed = candidate.trim();
    if (trimmed) {
      return { ok: true, id: trimmed };
    }
  }
  return {
    ok: false,
    error: 'Missing Product_ID on product payload object.',
  };
}

function buildExactProductMap<T extends object>(existingProducts: readonly T[]): Map<string, T> {
  const byPid = new Map<string, T>();
  for (const prod of existingProducts) {
    if (!isPlainRecord(prod)) continue;
    const rawId = prod.Product_ID;
    if (typeof rawId === 'string') {
      const pid = rawId.trim();
      if (pid && !byPid.has(pid)) {
        byPid.set(pid, prod as T);
      }
    }
  }
  return byPid;
}

function resolveProductIdStringsExact<T extends object>(
  rawIds: unknown[],
  fieldLabel: string,
  existingProducts: readonly T[]
): { ok: true; productIds: string[]; products: T[] } | BatchPayloadFailure {
  if (rawIds.length === 0) {
    return {
      ok: false,
      errorCode: 'EMPTY_PRODUCT_IDS_ARRAY',
      error: `"${fieldLabel}" array cannot be empty. Provide at least one valid Product_ID.`,
    };
  }

  const byPid = buildExactProductMap(existingProducts);
  const seen = new Set<string>();
  const resolvedIds: string[] = [];
  const resolvedProducts: T[] = [];
  const unknownIds: string[] = [];

  for (let i = 0; i < rawIds.length; i++) {
    const raw = rawIds[i];
    if (typeof raw !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_PRODUCT_ID_ELEMENT',
        error: `Invalid entry at ${fieldLabel}[${i}]: expected a Product_ID string, received ${describePayloadValueType(raw)}.`,
      };
    }
    const pid = raw.trim();
    if (!pid) {
      return {
        ok: false,
        errorCode: 'EMPTY_PRODUCT_ID_ELEMENT',
        error: `Invalid entry at ${fieldLabel}[${i}]: Product_ID cannot be empty.`,
      };
    }
    if (seen.has(pid)) continue;
    seen.add(pid);

    const matched = byPid.get(pid);
    if (!matched) {
      unknownIds.push(pid);
      continue;
    }
    resolvedIds.push(pid);
    resolvedProducts.push(matched);
  }

  if (unknownIds.length > 0) {
    const preview = unknownIds.slice(0, 10).join(', ');
    const more = unknownIds.length > 10 ? ` (+${unknownIds.length - 10} more)` : '';
    return {
      ok: false,
      errorCode: 'UNKNOWN_PRODUCT_IDS',
      error: `Unknown Product_ID(s) in "${fieldLabel}": ${preview}${more}.`,
    };
  }

  return {
    ok: true,
    productIds: resolvedIds,
    products: resolvedProducts,
  };
}

function validateObjectArrayField(
  arr: unknown,
  fieldLabel: 'products' | 'items'
): { ok: true; items: Record<string, unknown>[] } | BatchPayloadFailure {
  if (!Array.isArray(arr)) {
    return {
      ok: false,
      errorCode: fieldLabel === 'products' ? 'INVALID_PRODUCTS_TYPE' : 'INVALID_ITEMS_TYPE',
      error: `Invalid "${fieldLabel}" payload: expected an array of product objects, received ${describePayloadValueType(arr)}.`,
    };
  }
  if (arr.length === 0) {
    return {
      ok: false,
      errorCode: fieldLabel === 'products' ? 'EMPTY_PRODUCTS_ARRAY' : 'EMPTY_ITEMS_ARRAY',
      error: `"${fieldLabel}" array cannot be empty.`,
    };
  }
  const validated: Record<string, unknown>[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (!isPlainRecord(item)) {
      return {
        ok: false,
        errorCode: 'INVALID_PRODUCT_ITEM',
        error: `Invalid entry at ${fieldLabel}[${i}]: expected a product object, received ${describePayloadValueType(item)}.`,
      };
    }
    validated.push(item);
  }
  return { ok: true, items: validated };
}

export function resolveBatchProductsPayload<T extends object>(
  body: unknown,
  existingProducts: readonly T[],
  options: ResolveBatchProductsOptions = {}
): BatchProductsSuccess<Record<string, unknown>> | BatchPayloadFailure {
  const allowStoreFallback = options.allowStoreFallback === true;

  if (body !== undefined && body !== null && !isPlainRecord(body)) {
    return {
      ok: false,
      errorCode: 'INVALID_REQUEST_BODY',
      error: `Invalid request body: expected a JSON object, received ${describePayloadValueType(body)}.`,
    };
  }

  const obj = isPlainRecord(body) ? body : {};

  if (obj.products !== undefined) {
    const check = validateObjectArrayField(obj.products, 'products');
    if (!check.ok) return check;
    return { ok: true, products: check.items, source: 'products' };
  }

  if (obj.items !== undefined) {
    const check = validateObjectArrayField(obj.items, 'items');
    if (!check.ok) return check;
    return { ok: true, products: check.items, source: 'items' };
  }

  if (obj.product !== undefined) {
    if (!isPlainRecord(obj.product)) {
      return {
        ok: false,
        errorCode: 'INVALID_SINGLE_PRODUCT',
        error: `Invalid "product" payload: expected a single product object, received ${describePayloadValueType(obj.product)}.`,
      };
    }
    if (Object.keys(obj.product).length === 0) {
      return {
        ok: false,
        errorCode: 'EMPTY_SINGLE_PRODUCT',
        error: 'Single "product" object cannot be empty.',
      };
    }
    return { ok: true, products: [obj.product], source: 'product' };
  }

  if (obj.productIds !== undefined) {
    if (!Array.isArray(obj.productIds)) {
      return {
        ok: false,
        errorCode: 'INVALID_PRODUCT_IDS_TYPE',
        error: `Invalid "productIds" payload: expected an array of Product_ID strings, received ${describePayloadValueType(obj.productIds)}.`,
      };
    }
    const resolved = resolveProductIdStringsExact(obj.productIds, 'productIds', existingProducts);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      products: resolved.products as unknown as Record<string, unknown>[],
      source: 'productIds',
    };
  }

  if (allowStoreFallback) {
    if (!Array.isArray(existingProducts) || existingProducts.length === 0) {
      return {
        ok: false,
        errorCode: 'NO_LOCAL_PRODUCTS',
        error: 'No products available in local inventory to sync.',
      };
    }
    return {
      ok: true,
      products: [...existingProducts] as unknown as Record<string, unknown>[],
      source: 'store_fallback',
    };
  }

  return {
    ok: false,
    errorCode: 'MISSING_PRODUCTS_PAYLOAD',
    error: 'Products array is required. Provide "products", "items", "product", or "productIds".',
  };
}

export function resolveProductIdsBatchPayload<T extends object>(
  body: unknown,
  existingProducts: readonly T[]
): BatchProductIdsSuccess<T> | BatchPayloadFailure {
  if (body !== undefined && body !== null && !isPlainRecord(body)) {
    return {
      ok: false,
      errorCode: 'INVALID_REQUEST_BODY',
      error: `Invalid request body: expected a JSON object, received ${describePayloadValueType(body)}.`,
    };
  }

  const obj = isPlainRecord(body) ? body : {};

  if (obj.productIds !== undefined) {
    if (!Array.isArray(obj.productIds)) {
      return {
        ok: false,
        errorCode: 'INVALID_PRODUCT_IDS_TYPE',
        error: `Invalid "productIds" payload: expected an array of Product_ID strings, received ${describePayloadValueType(obj.productIds)}.`,
      };
    }
    const resolved = resolveProductIdStringsExact(obj.productIds, 'productIds', existingProducts);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      productIds: resolved.productIds,
      products: resolved.products,
      source: 'productIds',
    };
  }

  if (obj.products !== undefined) {
    const check = validateObjectArrayField(obj.products, 'products');
    if (!check.ok) return check;
    const extractedIds: string[] = [];
    for (let i = 0; i < check.items.length; i++) {
      const idCheck = readExactProductId(check.items[i]);
      if (!idCheck.ok) {
        return {
          ok: false,
          errorCode: 'MISSING_PRODUCT_ID_IN_ITEM',
          error: `Invalid entry at products[${i}]: ${idCheck.error}`,
        };
      }
      extractedIds.push(idCheck.id);
    }
    const resolved = resolveProductIdStringsExact(extractedIds, 'products', existingProducts);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      productIds: resolved.productIds,
      products: resolved.products,
      source: 'products',
    };
  }

  if (obj.items !== undefined) {
    const check = validateObjectArrayField(obj.items, 'items');
    if (!check.ok) return check;
    const extractedIds: string[] = [];
    for (let i = 0; i < check.items.length; i++) {
      const idCheck = readExactProductId(check.items[i]);
      if (!idCheck.ok) {
        return {
          ok: false,
          errorCode: 'MISSING_PRODUCT_ID_IN_ITEM',
          error: `Invalid entry at items[${i}]: ${idCheck.error}`,
        };
      }
      extractedIds.push(idCheck.id);
    }
    const resolved = resolveProductIdStringsExact(extractedIds, 'items', existingProducts);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      productIds: resolved.productIds,
      products: resolved.products,
      source: 'items',
    };
  }

  if (obj.product !== undefined) {
    if (!isPlainRecord(obj.product)) {
      return {
        ok: false,
        errorCode: 'INVALID_SINGLE_PRODUCT',
        error: `Invalid "product" payload: expected a single product object, received ${describePayloadValueType(obj.product)}.`,
      };
    }
    const idCheck = readExactProductId(obj.product);
    if (!idCheck.ok) {
      return {
        ok: false,
        errorCode: 'MISSING_PRODUCT_ID_IN_ITEM',
        error: `Invalid "product" payload: ${idCheck.error}`,
      };
    }
    const resolved = resolveProductIdStringsExact([idCheck.id], 'product', existingProducts);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      productIds: resolved.productIds,
      products: resolved.products,
      source: 'product',
    };
  }

  return {
    ok: false,
    errorCode: 'MISSING_PRODUCT_IDS',
    error: 'Product_ID list is required. Provide a non-empty "productIds" array (or "products", "items", or "product").',
  };
}
