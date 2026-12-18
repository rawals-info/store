export function isInternationalRegion(
  countryCode?: string | null,
  currencyCode?: string | null
): boolean {
  const cc = String(countryCode || "").trim().toLowerCase()
  const cur = String(currencyCode || "").trim().toLowerCase()
  if (cc && cc !== "in") return true
  if (cur && cur !== "inr") return true
  return false
}

export function isProductInternationalEligible(productOrItem: any): boolean {
  if (!productOrItem) return false
  const meta =
    productOrItem.product?.metadata ||
    productOrItem.variant?.product?.metadata ||
    productOrItem.metadata ||
    {}
  const flag = meta.international_eligible
  return flag === true || String(flag).toLowerCase() === "true"
}

export interface IneligibleItemInfo {
  id: string
  title: string
  variant_title?: string | null
}

export function findIneligibleInternationalItems(items: any[] | undefined | null): IneligibleItemInfo[] {
  if (!Array.isArray(items)) return []
  const blocked: IneligibleItemInfo[] = []
  for (const item of items) {
    const metaType = item?.metadata?.type
    if (metaType === "cod_fee" || metaType === "transit_protection") continue
    if (!isProductInternationalEligible(item)) {
      blocked.push({
        id: String(item.id || ""),
        title: String(item.title || "Item"),
        variant_title: item.variant_title || null,
      })
    }
  }
  return blocked
}

export function parseWeightGramsFromTitle(title?: string | null): number | null {
  const text = String(title || "").trim()
  if (!text) return null
  const match = text.match(/(\d+(?:\.\d+)?)\s*(kg|g(?:ms?|rams?)?)\b/i)
  if (!match) return null
  const num = Number(match[1])
  if (!Number.isFinite(num) || num <= 0) return null
  const unit = match[2].toLowerCase()
  return Math.round(unit.startsWith("k") ? num * 1000 : num)
}

export function resolveItemWeightGrams(item: any): number {
  const numericCandidates = [
    item?.variant?.weight,
    item?.variant?.metadata?.weight_grams,
  ]
  for (const val of numericCandidates) {
    const num = Number(val)
    if (Number.isFinite(num) && num > 0) return num
  }

  const titleCandidates = [
    item?.variant_title,
    item?.variant?.title,
    item?.title,
  ]
  for (const title of titleCandidates) {
    const parsed = parseWeightGramsFromTitle(title)
    if (parsed && parsed > 0) return parsed
  }

  const fallbackCandidates = [
    item?.product?.metadata?.weight_grams,
    item?.variant?.product?.metadata?.weight_grams,
    item?.metadata?.weight_grams,
    item?.product?.weight,
  ]
  for (const val of fallbackCandidates) {
    const num = Number(val)
    if (Number.isFinite(num) && num > 0) return num
  }

  // Safe default if variant weight is missing so shipping is never under-quoted at 0g
  return 500
}

export function computePackagingGrams(
  netGrams: number,
  baseTareGrams = 250
): number {
  if (!Number.isFinite(netGrams) || netGrams <= 0) return 0
  const safeBase = Math.max(0, Number(baseTareGrams ?? 250))
  if (netGrams <= 500) {
    return safeBase === 250 ? 200 : Math.round(safeBase * 0.8)
  }
  if (netGrams <= 1500) {
    return safeBase
  }
  const extraKg = Math.ceil((netGrams - 1500) / 1000)
  return safeBase + extraKg * 150
}

export function computeChargeableWeightGrams(
  packedGrams: number,
  boxDimsCm?: { l: number; w: number; h: number }
): { volumetricGrams: number; chargeableGrams: number } {
  if (!Number.isFinite(packedGrams) || packedGrams <= 0) {
    return { volumetricGrams: 0, chargeableGrams: 0 }
  }
  const dims = boxDimsCm || (
    packedGrams <= 750
      ? { l: 20, w: 15, h: 10 }
      : packedGrams <= 1500
      ? { l: 25, w: 20, h: 12 }
      : { l: 25, w: 20, h: 12 + Math.ceil((packedGrams - 1500) / 1000) * 4 }
  )
  const volumetricGrams = Math.round(((dims.l * dims.w * dims.h) / 5000) * 1000)
  const rawChargeable = Math.max(packedGrams, volumetricGrams)
  const chargeableGrams = Math.max(500, Math.ceil(rawChargeable / 500) * 500)
  return { volumetricGrams, chargeableGrams }
}

export interface CartWeightBreakdown {
  net_weight_grams: number
  packaging_weight_grams: number
  packed_weight_grams: number
  volumetric_weight_grams: number
  chargeable_weight_grams: number
}

export function computeCartWeightBreakdown(
  items: any[] | undefined | null,
  tareWeightGrams = 250
): CartWeightBreakdown {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      net_weight_grams: 0,
      packaging_weight_grams: 0,
      packed_weight_grams: 0,
      volumetric_weight_grams: 0,
      chargeable_weight_grams: 0,
    }
  }
  let net = 0
  for (const item of items) {
    const metaType = item?.metadata?.type
    if (metaType === "cod_fee" || metaType === "transit_protection") continue
    const qty = Math.max(1, Number(item?.quantity || item?.detail?.quantity || 1))
    net += resolveItemWeightGrams(item) * qty
  }
  if (net <= 0) {
    return {
      net_weight_grams: 0,
      packaging_weight_grams: 0,
      packed_weight_grams: 0,
      volumetric_weight_grams: 0,
      chargeable_weight_grams: 0,
    }
  }
  const net_weight_grams = Math.round(net)
  const packaging_weight_grams = computePackagingGrams(net_weight_grams, tareWeightGrams)
  const packed_weight_grams = net_weight_grams + packaging_weight_grams
  const { volumetricGrams, chargeableGrams } = computeChargeableWeightGrams(packed_weight_grams)
  return {
    net_weight_grams,
    packaging_weight_grams,
    packed_weight_grams,
    volumetric_weight_grams: volumetricGrams,
    chargeable_weight_grams: chargeableGrams,
  }
}

export function computeCartWeightGrams(
  items: any[] | undefined | null,
  tareWeightGrams = 250
): number {
  return computeCartWeightBreakdown(items, tareWeightGrams).packed_weight_grams
}
