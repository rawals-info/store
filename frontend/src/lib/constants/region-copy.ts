const DEFAULT_FEATURED_COUNTRIES = ["in", "us", "gb", "sg", "ae", "ca", "au"]

export const FEATURED_STOREFRONT_CODES: string[] = (() => {
  const raw = process.env.NEXT_PUBLIC_FEATURED_COUNTRIES || ""
  const parsed = raw
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c))
  return parsed.length > 0 ? Array.from(new Set(parsed)) : DEFAULT_FEATURED_COUNTRIES
})()

export const LISTED_STOREFRONTS = new Set(FEATURED_STOREFRONT_CODES)

const regionDisplayNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null

export function getCountryDisplayName(code?: string | null): string {
  const cc = String(code || "").trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(cc)) return "Global"
  if (cc === "US") return "USA"
  if (cc === "GB") return "UK"
  if (cc === "AE") return "UAE"
  try {
    return regionDisplayNames?.of(cc) || cc
  } catch {
    return cc
  }
}

export interface RegionGuidance {
  tone: "warning" | "info"
  targetCode: string
  flagCode: string
  title: string
  body: string
  primaryLabel: string
  secondaryLabel: string
  primaryFirst: boolean
}

/**
 * Computes clear, non-redundant guidance when a visitor's detected country
 * differs from the storefront they are currently viewing.
 */
export function getRegionGuidance(params: {
  detectedGeo?: string | null
  currentCode?: string | null
  indiaFreeThreshold?: number
}): RegionGuidance | null {
  const geo = String(params.detectedGeo || "").trim().toLowerCase()
  const current = String(params.currentCode || "in").trim().toLowerCase()
  const freeThreshold = Math.max(0, Number(params.indiaFreeThreshold ?? 500))
  if (!/^[a-z]{2}$/.test(geo) || !/^[a-z]{2}$/.test(current)) return null

  const currentName = getCountryDisplayName(current)
  const isGeoListed = LISTED_STOREFRONTS.has(geo)
  const target = resolveGeoStorefront(geo)
  if (!target || target === current) return null

  // 1. India visitor on an international storefront (/us, /ca, /gb, etc.)
  if (geo === "in" && current !== "in") {
    return {
      tone: "warning",
      targetCode: "in",
      flagCode: "in",
      title: "Switch to India Store (₹ INR)",
      body: `You're on our international US$ store. Switch to our India store for ₹ INR pricing, free shipping over ₹${freeThreshold}, and Cash on Delivery.`,
      primaryLabel: "Go to India Store (₹)",
      secondaryLabel: "Stay Here",
      primaryFirst: true,
    }
  }

  // 2. Non-India visitor on the India-only storefront (/in)
  if (geo !== "in" && current === "in") {
    const targetName = isGeoListed ? getCountryDisplayName(target) : "Global Store"
    return {
      tone: "warning",
      targetCode: target,
      flagCode: target,
      title: "Delivering Outside India?",
      body: isGeoListed
        ? `This is our India-only store (₹ INR). Switch to our ${targetName} store for US$ pricing and international air shipping.`
        : "This India store only ships within India. Please use our Global store to pay in US$ and ship worldwide.",
      primaryLabel: isGeoListed ? `Go to ${targetName} (US$)` : "Go to Global Store (US$)",
      secondaryLabel: "Stay Here",
      primaryFirst: true,
    }
  }

  // 3. Listed intl visitor (e.g. US on /ca, or CA on /us) viewing another intl storefront
  if (isGeoListed && target !== current) {
    const targetName = getCountryDisplayName(target)
    return {
      tone: "info",
      targetCode: target,
      flagCode: target,
      title: `You're on our ${currentName} Store`,
      body: `Prices are in US$ and you can checkout normally from here — or switch to our ${targetName} store if you prefer.`,
      primaryLabel: `Switch to ${targetName} (US$)`,
      secondaryLabel: "Continue Here",
      primaryFirst: true,
    }
  }

  // 4. Non-listed intl visitor (e.g. Russia, Japan) viewing a non-US listed intl storefront (/ca, /gb)
  if (!isGeoListed && current !== "us" && current !== "in") {
    return {
      tone: "info",
      targetCode: "us",
      flagCode: "us",
      title: `You're on our ${currentName} Store`,
      body: "All our international stores use US$ checkout, so you can order normally from here — or head to our Global (US$) store.",
      primaryLabel: "Go to Global (US$)",
      secondaryLabel: "Continue Here",
      primaryFirst: false,
    }
  }

  return null
}

/**
 * Maps any detected ISO-2 visitor country to its target storefront.
 * India -> "in"; listed international storefronts -> themselves;
 * all other countries (e.g. jp, vn, fr) -> "us" (never "in").
 */
export function resolveGeoStorefront(detectedIso?: string | null): string | null {
  const cc = String(detectedIso || "").trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(cc)) return null
  if (cc === "in") return "in"
  return LISTED_STOREFRONTS.has(cc) ? cc : "us"
}

export function isIntlCountry(countryCode?: string | null): boolean {
  const cc = String(countryCode || "in").trim().toLowerCase()
  return Boolean(cc && cc !== "in")
}

export function isIntlEligibleProduct(productOrItem: any): boolean {
  if (!productOrItem) return false
  const meta =
    productOrItem.product?.metadata ||
    productOrItem.variant?.product?.metadata ||
    productOrItem.metadata ||
    {}
  const flag = meta.international_eligible
  return flag === true || String(flag).toLowerCase() === "true"
}

export interface RegionCopy {
  isIntl: boolean
  currencyCode: "USD" | "INR"
  currencySymbol: "US$" | "₹"
  freeShippingThresholdLabel: string
  deliverySlaShort: string
  deliverySlaLong: string
  dispatchPromise: string
  paymentSummary: string
  qualityTag: string
  footerDeliveryHeading: string
  footerDeliverySub: string
}

export function getRegionCopy(
  countryCode?: string | null,
  thresholds?: { indiaFreeThreshold?: number; intlFreeThreshold?: number }
): RegionCopy {
  const isIntl = isIntlCountry(countryCode)
  const indiaThresh = Math.max(0, Number(thresholds?.indiaFreeThreshold ?? 500))
  const intlThresh = Math.max(0, Number(thresholds?.intlFreeThreshold ?? 499))
  if (isIntl) {
    return {
      isIntl: true,
      currencyCode: "USD",
      currencySymbol: "US$",
      freeShippingThresholdLabel: `US$${intlThresh}+`,
      deliverySlaShort: "5–8d Air Express",
      deliverySlaLong: "5–8 Business Days Worldwide Air (DHL / FedEx)",
      dispatchPromise: "Fresh-Batch Export Dispatch (24h Vacuum-Sealed)",
      paymentSummary: "Visa · Mastercard · Amex · PayPal",
      qualityTag: "Export-Grade Vacuum Seal · 100% Veg · Dairy-Free",
      footerDeliveryHeading: "Global Air Express",
      footerDeliverySub: "50+ countries in 5–8 business days",
    }
  }
  return {
    isIntl: false,
    currencyCode: "INR",
    currencySymbol: "₹",
    freeShippingThresholdLabel: `₹${indiaThresh}+`,
    deliverySlaShort: "24–48h Air Dispatch",
    deliverySlaLong: "24–48 Hours Pan-India Express",
    dispatchPromise: "Same-Day Dispatch (Orders before 2 PM IST)",
    paymentSummary: "UPI · Cards · 50% Split COD",
    qualityTag: "FSSAI Reg. 22725113001738 · 100% Pure Veg",
    footerDeliveryHeading: "Pan-India Delivery",
    footerDeliverySub: "All 28 states in 24–48 hours",
  }
}
