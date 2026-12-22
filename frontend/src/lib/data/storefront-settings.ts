import { cache } from "react"

export interface StorefrontThresholds {
  indiaFreeThreshold: number
  intlFreeThreshold: number
}

const DEFAULT_THRESHOLDS: StorefrontThresholds = {
  indiaFreeThreshold: 500,
  intlFreeThreshold: 499,
}

/**
 * Cached server-side fetch of storefront free-shipping thresholds.
 * Cached for 24h (and reset on every frontend rebuild/deploy) to avoid runtime backend chatter.
 */
export const getStorefrontThresholds = cache(async (): Promise<StorefrontThresholds> => {
  const baseUrl = (
    process.env.MEDUSA_BACKEND_URL ||
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
    "http://localhost:9000"
  ).replace(/\/+$/, "")
  const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

  try {
    const res = await fetch(`${baseUrl}/store/checkout-settings`, {
      headers: pubKey ? { "x-publishable-api-key": pubKey } : {},
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return DEFAULT_THRESHOLDS
    const data = await res.json()
    return {
      indiaFreeThreshold: Number(data?.free_shipping_threshold_inr || DEFAULT_THRESHOLDS.indiaFreeThreshold),
      intlFreeThreshold: Number(data?.intl_free_shipping_threshold_usd || DEFAULT_THRESHOLDS.intlFreeThreshold),
    }
  } catch {
    return DEFAULT_THRESHOLDS
  }
})
