import axios from "axios"
import { getShiprocketConfig, getShiprocketToken } from "./shiprocket"
import { createRedisQueueBackend } from "./redis-kv"
import { type CheckoutSettings, updateCheckoutSettings } from "./checkout-settings"

export type IntlShippingTier = "standard" | "express"

export interface IntlShippingOption {
  tier: IntlShippingTier
  label: string
  courier_name: string
  estimated_days: string
  shipping_usd: number
  base_rate_inr: number
  marked_up_inr: number
}

export interface IntlShippingQuoteInput {
  countryCode: string
  postalCode?: string
  totalWeightGrams: number
  subtotalUsd: number
  markupPercent: number
  freeShippingThresholdUsd: number
  usdInrRate: number
  shippingTier?: IntlShippingTier
}

export interface IntlShippingQuoteResult {
  shipping_usd: number
  base_rate_inr: number
  marked_up_inr: number
  free_shipping_applied: boolean
  carrier_label: string
  courier_name: string
  estimated_days: string
  selected_tier: IntlShippingTier
  options: IntlShippingOption[]
  source: "delhivery_intl" | "shiprocket" | "cache" | "fallback" | "free_threshold"
}

export function convertInrToCleanUsd(inrAmount: number, usdInrRate: number): number {
  const rate = usdInrRate > 0 ? usdInrRate : 85
  const rawUsd = inrAmount / rate
  if (rawUsd <= 0) return 0
  return Math.max(10, Number(rawUsd.toFixed(2)))
}

export function computeMarkedUpRate(
  baseRateInr: number,
  markupPercent: number,
  usdInrRate: number
): { markedUpInr: number; shippingUsd: number } {
  const safeBase = Math.max(0, Number(baseRateInr || 0))
  const safeMarkup = Math.max(0, Number(markupPercent || 0))
  const markedUpInr = Math.round(safeBase * (1 + safeMarkup / 100))
  const shippingUsd = convertInrToCleanUsd(markedUpInr, usdInrRate)
  return { markedUpInr, shippingUsd }
}

// ponytail: deterministic weight-slab fallback if Shiprocket International API is unavailable or timed out
export function getFallbackIntlRateInr(countryCode: string, totalWeightGrams: number): number {
  const cc = String(countryCode || "").trim().toUpperCase()
  const kg = Math.max(0.5, totalWeightGrams / 1000)
  const slabs = Math.ceil(kg * 2) // 500g increments

  const isNearAsiaOrGulf = ["AE", "SA", "QA", "OM", "KW", "BH", "SG", "MY", "TH", "LK", "NP", "BD"].includes(cc)
  if (isNearAsiaOrGulf) {
    return 1400 + Math.max(0, slabs - 1) * 450
  }
  const isUkOrEu = ["GB", "DE", "FR", "NL", "IT", "ES", "IE", "CH", "SE", "NO", "DK"].includes(cc)
  if (isUkOrEu) {
    return 1900 + Math.max(0, slabs - 1) * 600
  }
  // USA, Canada, Australia, NZ, Rest of World
  return 2100 + Math.max(0, slabs - 1) * 650
}

export function getDelhiveryIntlConfig() {
  const apiUrl = (process.env.DELHIVERY_INTL_API_URL || "").trim()
  const token = (
    process.env.DELHIVERY_INTL_TOKEN ||
    (apiUrl ? process.env.DELHIVERY_API_TOKEN : "") ||
    ""
  ).trim()
  const originPin = (process.env.DELHIVERY_ORIGIN_PIN || "282001").trim()
  const enabled = Boolean(token || apiUrl)
  const resolvedUrl = (apiUrl || "https://api-crossborder.delhivery.com/v1/rate-calculator").replace(/\/+$/, "")
  return { enabled, token, apiUrl: resolvedUrl, originPin }
}

async function readCachedIntlRate(cacheKey: string): Promise<number | null> {
  try {
    const kv = createRedisQueueBackend()
    const cached = await kv.get(cacheKey)
    if (cached && Number(cached) > 0) return Number(cached)
  } catch {
    // Redis cache optional
  }
  return null
}

async function writeCachedIntlRate(cacheKey: string, rateInr: number): Promise<void> {
  try {
    const kv = createRedisQueueBackend()
    await kv.set(cacheKey, String(rateInr), 900) // 15 min TTL
  } catch {
    // ignore cache write error
  }
}

export async function fetchDelhiveryIntlRateInr(input: {
  countryCode: string
  postalCode?: string
  chargeableGrams: number
  subtotalUsd: number
}): Promise<number | null> {
  const dlvIntl = getDelhiveryIntlConfig()
  if (!dlvIntl.enabled || !dlvIntl.token) return null

  const { data } = await axios.post(
    dlvIntl.apiUrl,
    {
      origin_pincode: dlvIntl.originPin,
      destination_country: input.countryCode,
      destination_zipcode: input.postalCode || "",
      weight: input.chargeableGrams,
      declared_value: input.subtotalUsd,
    },
    {
      headers: {
        Authorization: `Bearer ${dlvIntl.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      timeout: 8000,
    }
  )

  const candidates = [
    data?.rate,
    data?.total_amount,
    data?.data?.rate,
    data?.data?.total_amount,
    data?.charges?.total,
  ]
  for (const val of candidates) {
    const num = Number(val)
    if (Number.isFinite(num) && num > 0) return num
  }
  return null
}

interface CachedTierCourier {
  courier_name: string
  rate_inr: number
  estimated_days: string
}

interface CachedShiprocketTiers {
  standard: CachedTierCourier
  express?: CachedTierCourier | null
}

function parseMaxEtdDays(etdRaw: any): number {
  const nums = String(etdRaw || "")
    .match(/\d+/g)
    ?.map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
  if (!nums || nums.length === 0) return 99
  return Math.max(...nums)
}

function formatEtdDays(etdRaw: any, fallback: string): string {
  const clean = String(etdRaw || "").replace(/\s*-\s*/g, "–").trim()
  if (!clean) return fallback
  return /day/i.test(clean) ? clean : `${clean} Business Days`
}

async function readCachedIntlTiers(cacheKey: string): Promise<CachedShiprocketTiers | null> {
  try {
    const kv = createRedisQueueBackend()
    const cached = await kv.get(cacheKey)
    if (!cached) return null
    const parsed = JSON.parse(cached)
    if (parsed?.standard?.rate_inr > 0) return parsed as CachedShiprocketTiers
  } catch {
    // optional
  }
  return null
}

async function writeCachedIntlTiers(cacheKey: string, tiers: CachedShiprocketTiers): Promise<void> {
  try {
    const kv = createRedisQueueBackend()
    await kv.set(cacheKey, JSON.stringify(tiers), 900) // 15 min TTL
  } catch {
    // ignore
  }
}

export async function calculateInternationalShippingQuote(
  input: IntlShippingQuoteInput
): Promise<IntlShippingQuoteResult> {
  const requestedTier: IntlShippingTier = input.shippingTier === "express" ? "express" : "standard"
  const threshold = Number(input.freeShippingThresholdUsd || 0)
  if (threshold > 0 && input.subtotalUsd >= threshold) {
    const freeOpt: IntlShippingOption = {
      tier: "standard",
      label: "International Air Express",
      courier_name: "Priority Air Courier",
      estimated_days: "5–8 Business Days",
      shipping_usd: 0,
      base_rate_inr: 0,
      marked_up_inr: 0,
    }
    return {
      shipping_usd: 0,
      base_rate_inr: 0,
      marked_up_inr: 0,
      free_shipping_applied: true,
      carrier_label: freeOpt.label,
      courier_name: freeOpt.courier_name,
      estimated_days: freeOpt.estimated_days,
      selected_tier: "standard",
      options: [freeOpt],
      source: "free_threshold",
    }
  }

  const cc = String(input.countryCode || "US").trim().toUpperCase()
  const postalPrefix =
    String(input.postalCode || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "")
      .slice(0, 4) || "ANY"
  const weightBucket = Math.max(500, Math.ceil(Math.max(1, input.totalWeightGrams) / 500) * 500)
  const dlvIntl = getDelhiveryIntlConfig()
  const cfg = getShiprocketConfig()

  let tiers: CachedShiprocketTiers | null = null
  let source: IntlShippingQuoteResult["source"] = "fallback"

  // 1. Primary — Delhivery International / Cross-Border API
  if (dlvIntl.enabled) {
    const dlvCacheKey = `intl_rate:delhivery_intl:${cc}:${postalPrefix}:${weightBucket}`
    const cachedDlv = await readCachedIntlRate(dlvCacheKey)
    if (cachedDlv != null) {
      tiers = {
        standard: { courier_name: "Delhivery Cross-Border Standard", rate_inr: cachedDlv, estimated_days: "7–12 Business Days" },
        express: { courier_name: "Delhivery Cross-Border Express", rate_inr: Math.round(cachedDlv * 1.3), estimated_days: "5–7 Business Days" },
      }
      source = "cache"
    } else {
      try {
        const liveDlv = await fetchDelhiveryIntlRateInr({
          countryCode: cc,
          postalCode: input.postalCode,
          chargeableGrams: weightBucket,
          subtotalUsd: input.subtotalUsd,
        })
        if (liveDlv != null && liveDlv > 0) {
          tiers = {
            standard: { courier_name: "Delhivery Cross-Border Standard", rate_inr: liveDlv, estimated_days: "7–12 Business Days" },
            express: { courier_name: "Delhivery Cross-Border Express", rate_inr: Math.round(liveDlv * 1.3), estimated_days: "5–7 Business Days" },
          }
          source = "delhivery_intl"
          await writeCachedIntlRate(dlvCacheKey, liveDlv)
        }
      } catch {
        // fall through to ShiprocketX
      }
    }
  }

  // 2. Secondary — ShiprocketX International API
  if (tiers == null && !cfg.mockMode) {
    const srCacheKey = `intl_rate:shiprocket_tiers:${cc}:${postalPrefix}:${weightBucket}`
    const cachedSr = await readCachedIntlTiers(srCacheKey)
    if (cachedSr != null) {
      tiers = cachedSr
      source = "cache"
    } else {
      try {
        const token = await getShiprocketToken()
        const { data } = await axios.get(
          `${cfg.baseUrl}/v1/external/international/courier/serviceability`,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: {
              pickup_postcode: cfg.originPin,
              delivery_country: cc,
              postal_code: input.postalCode || "",
              weight: (weightBucket / 1000).toFixed(2),
              cod: 0,
            },
            timeout: 8000,
          }
        )

        const couriers: any[] = data?.data?.available_courier_companies || data?.data || []
        const parsed = couriers
          .map((c) => {
            const rawRate = typeof c?.rate === "object" && c?.rate !== null ? c.rate.rate : c?.rate
            const rateInr = Number(rawRate || c?.freight_charge || 0)
            const name = String(c?.courier_name || "International Air Courier").trim()
            const etdRaw = c?.estimated_delivery_days || c?.etd_days || ""
            return {
              courier_name: name,
              rate_inr: rateInr,
              estimated_days: formatEtdDays(etdRaw, "7–12 Business Days"),
              max_days: parseMaxEtdDays(etdRaw),
            }
          })
          .filter((c) => Number.isFinite(c.rate_inr) && c.rate_inr > 0)

        if (parsed.length > 0) {
          const byCheapest = [...parsed].sort((a, b) => a.rate_inr - b.rate_inr)
          const standard = byCheapest[0]

          // Pick fastest courier with strictly shorter max_days (or fastest overall if distinct)
          const fasterCandidates = parsed
            .filter((c) => c.max_days < standard.max_days && c.rate_inr >= standard.rate_inr)
            .sort((a, b) => a.max_days - b.max_days || a.rate_inr - b.rate_inr)
          const express = fasterCandidates[0] || null

          tiers = {
            standard: {
              courier_name: standard.courier_name,
              rate_inr: standard.rate_inr,
              estimated_days: standard.estimated_days,
            },
            express: express
              ? {
                  courier_name: express.courier_name,
                  rate_inr: express.rate_inr,
                  estimated_days: express.estimated_days,
                }
              : null,
          }
          source = "shiprocket"
          await writeCachedIntlTiers(srCacheKey, tiers)
        }
      } catch {
        // fall through to deterministic slab fallback
      }
    }
  }

  // 3. Tertiary — Deterministic Zone x 500g-Slab Fallback
  if (tiers == null) {
    const fallbackInr = getFallbackIntlRateInr(cc, weightBucket)
    tiers = {
      standard: {
        courier_name: "International Air Standard",
        rate_inr: fallbackInr,
        estimated_days: "8–12 Business Days",
      },
      express: {
        courier_name: "DHL / FedEx Air Express",
        rate_inr: Math.round(fallbackInr * 1.35),
        estimated_days: "5–7 Business Days",
      },
    }
    source = "fallback"
  }

  const options: IntlShippingOption[] = []
  const stdCalc = computeMarkedUpRate(tiers.standard.rate_inr, input.markupPercent, input.usdInrRate)
  options.push({
    tier: "standard",
    label: "Standard International Air",
    courier_name: tiers.standard.courier_name,
    estimated_days: tiers.standard.estimated_days,
    shipping_usd: stdCalc.shippingUsd,
    base_rate_inr: tiers.standard.rate_inr,
    marked_up_inr: stdCalc.markedUpInr,
  })

  if (tiers.express) {
    const expCalc = computeMarkedUpRate(tiers.express.rate_inr, input.markupPercent, input.usdInrRate)
    options.push({
      tier: "express",
      label: "Express International Air",
      courier_name: tiers.express.courier_name,
      estimated_days: tiers.express.estimated_days,
      shipping_usd: expCalc.shippingUsd,
      base_rate_inr: tiers.express.rate_inr,
      marked_up_inr: expCalc.markedUpInr,
    })
  }

  const selected = options.find((o) => o.tier === requestedTier) || options[0]

  return {
    shipping_usd: selected.shipping_usd,
    base_rate_inr: selected.base_rate_inr,
    marked_up_inr: selected.marked_up_inr,
    free_shipping_applied: false,
    carrier_label: `${selected.label} (${selected.courier_name})`,
    courier_name: selected.courier_name,
    estimated_days: selected.estimated_days,
    selected_tier: selected.tier,
    options,
    source,
  }
}

const FX_FAVOURABLE_BUFFER = 0.98 // 2% lower USD/INR rate = safer higher USD shipping to cover FX spread
const FX_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000
const FX_RETRY_INTERVAL_MS = 60 * 60 * 1000
let inFlightFxSync: Promise<CheckoutSettings> | null = null

/**
 * Returns the live USD -> INR rate for international shipping only.
 * Syncs once per 24h from open.er-api.com with a 2% buffer in our favour.
 * If unreachable, keeps previous day's rate and retries in 1 hour.
 */
export async function syncLiveUsdInrSettings(
  container: any,
  settings: CheckoutSettings,
  options?: { force?: boolean }
): Promise<CheckoutSettings> {
  const nextSyncMs = settings.intl_fx_sync?.next_sync_at
    ? Date.parse(settings.intl_fx_sync.next_sync_at)
    : 0
  if (!options?.force && Number.isFinite(nextSyncMs) && nextSyncMs > Date.now()) {
    return settings
  }

  if (inFlightFxSync) return inFlightFxSync

  inFlightFxSync = (async () => {
    const now = new Date()
    const nowIso = now.toISOString()
    try {
      const resp = await axios.get("https://open.er-api.com/v6/latest/USD", {
        timeout: 2500,
      })
      const rawRate = Number(resp?.data?.rates?.INR)
      if (resp?.data?.result !== "success" || !Number.isFinite(rawRate) || rawRate <= 0) {
        throw new Error("Invalid FX rate response from open.er-api.com")
      }
      // Round down slightly after 2% buffer so shipping USD is always in our favour
      const effectiveRate = Number((rawRate * FX_FAVOURABLE_BUFFER).toFixed(2))
      const nextSyncIso = new Date(now.getTime() + FX_SYNC_INTERVAL_MS).toISOString()

      return await updateCheckoutSettings(
        container,
        {
          intl_usd_inr_rate: effectiveRate,
          intl_fx_sync: {
            status: "success",
            raw_rate: Number(rawRate.toFixed(2)),
            effective_rate: effectiveRate,
            last_attempt_at: nowIso,
            last_success_at: nowIso,
            next_sync_at: nextSyncIso,
            is_manual_override: false,
          },
        },
        { skipAuditLog: true }
      )
    } catch (err: any) {
      const fallbackRate = Number(settings.intl_usd_inr_rate || 85)
      const nextRetryIso = new Date(now.getTime() + FX_RETRY_INTERVAL_MS).toISOString()
      return await updateCheckoutSettings(
        container,
        {
          intl_fx_sync: {
            ...(settings.intl_fx_sync || { effective_rate: fallbackRate }),
            status: "failed",
            effective_rate: fallbackRate,
            last_attempt_at: nowIso,
            next_sync_at: nextRetryIso,
            error: String(err?.message || "FX API unreachable").slice(0, 120),
          },
        },
        { skipAuditLog: true }
      )
    } finally {
      inFlightFxSync = null
    }
  })()

  return inFlightFxSync
}

export async function getLiveUsdInrRate(
  container: any,
  settings: CheckoutSettings
): Promise<number> {
  const synced = await syncLiveUsdInrSettings(container, settings)
  return Number(synced.intl_usd_inr_rate || settings.intl_usd_inr_rate || 85)
}
