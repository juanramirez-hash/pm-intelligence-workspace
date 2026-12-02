// NAV-001: targets of the legacy redirects (pure, tested without a router).

// EX-001: the Panorama ejecutivo (/executive, /executive/attention/:domain and the
// old /attention/:domain) was retired. Its addresses go to "Mi día" for everybody;
// the query string and the hash belonged to the retired screen (period preset,
// anchor, queue view), so they are not kept.
export const MY_DAY_PATH = '/'

export function retiredExecutiveTarget(): string {
  return MY_DAY_PATH
}

// MB-001: the sales workspace is replaced by the brand directory.
export const BRANDS_PATH = '/brands'

export function salesTarget(search = '', hash = ''): string {
  return `${BRANDS_PATH}${search}${hash}`
}

/** /brands/:brandId opens the Ventas tab, keeping the period and the hash. */
export function brandIndexTarget(
  brandId: string | undefined,
  search = '',
  hash = '',
): string {
  return brandId
    ? `${BRANDS_PATH}/${encodeURIComponent(brandId)}/ventas${search}${hash}`
    : `${BRANDS_PATH}${search}${hash}`
}
