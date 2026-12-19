export const LISTED_STOREFRONTS = new Set(["in", "us", "gb", "ca", "au", "sg", "ae"])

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

export function getRegionCopy(countryCode?: string | null): RegionCopy {
  const isIntl = isIntlCountry(countryCode)
  if (isIntl) {
    return {
      isIntl: true,
      currencyCode: "USD",
      currencySymbol: "US$",
      freeShippingThresholdLabel: "US$499+",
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
    freeShippingThresholdLabel: "₹500+",
    deliverySlaShort: "24–48h Air Dispatch",
    deliverySlaLong: "24–48 Hours Pan-India Express",
    dispatchPromise: "Same-Day Dispatch (Orders before 2 PM IST)",
    paymentSummary: "UPI · Cards · 50% Split COD",
    qualityTag: "FSSAI Reg. 22725113001738 · 100% Pure Veg",
    footerDeliveryHeading: "Pan-India Delivery",
    footerDeliverySub: "All 28 states in 24–48 hours",
  }
}
