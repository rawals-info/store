import { cache } from "react"
import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"
import { INDIA_REGION, listIndiaRegions } from "@lib/constants/india-region"

let cachedRegions: HttpTypes.StoreRegion[] | null = null
let cachedAt = 0
const REGION_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour

export const listRegions = cache(async (): Promise<HttpTypes.StoreRegion[]> => {
  const now = Date.now()
  if (cachedRegions && now - cachedAt < REGION_CACHE_TTL_MS) {
    return cachedRegions
  }
  try {
    const res = await sdk.client.fetch<{ regions: HttpTypes.StoreRegion[] }>(
      "/store/regions",
      {
        method: "GET",
        next: { revalidate: 3600 },
      }
    )
    const regions = res?.regions?.length ? res.regions : listIndiaRegions()
    cachedRegions = regions
    cachedAt = now
    return regions
  } catch {
    return listIndiaRegions()
  }
})

/**
 * Resolves region by ISO-2 country code.
 * Preserves the 0ms INDIA_REGION fast-path for "in" while supporting all international regions.
 */
export const getRegion = cache(
  async (countryCode?: string | null): Promise<HttpTypes.StoreRegion> => {
    const cc = String(countryCode || "in").trim().toLowerCase()
    if (!cc || cc === "in") {
      return INDIA_REGION
    }

    const regions = await listRegions()
    const matched = regions.find((r) =>
      r.countries?.some((c) => c.iso_2?.toLowerCase() === cc)
    )
    if (matched) return matched

    const intlFallback = regions.find((r) =>
      r.currency_code?.toLowerCase() === "usd"
    )
    return intlFallback || INDIA_REGION
  }
)
