export interface ItemNetEntry {
  id: string
  net: number
}

export interface CheckoutAdjustmentSpec {
  item_id: string
  amount: number
}

export interface CheckoutPricingResult {
  netProductTotal: number
  prepaidDiscount: number
  roundOffDiscount: number
  netPayableItems: number
  targetShippingAmount: number
  prepaidAdjustments: CheckoutAdjustmentSpec[]
  roundOffAdjustments: CheckoutAdjustmentSpec[]
}

function distributeAdjustment(
  entries: ItemNetEntry[],
  totalToSubtract: number
): CheckoutAdjustmentSpec[] {
  const positive = entries.filter((e) => e.net > 0)
  if (positive.length === 0 || totalToSubtract <= 0) return []

  const sumNet = positive.reduce((s, e) => s + e.net, 0)
  let remaining = totalToSubtract
  const specs: CheckoutAdjustmentSpec[] = []

  for (let i = 0; i < positive.length; i++) {
    const entry = positive[i]
    const isLast = i === positive.length - 1
    const share = isLast
      ? Number(remaining.toFixed(4))
      : Number(((totalToSubtract * entry.net) / sumNet).toFixed(4))
    const bounded = Math.max(0, Math.min(entry.net, share))
    if (bounded > 0) {
      specs.push({ item_id: entry.id, amount: bounded })
      remaining = Number((remaining - bounded).toFixed(4))
    }
  }
  return specs
}

/**
 * Computes prepaid discount, Indian-tax nearest-rupee round-off, and
 * net-payable free shipping threshold (>= freeShippingThreshold after discounts).
 */
export function computeCheckoutPricing(params: {
  itemNets: ItemNetEntry[]
  paymentMode: "prepaid" | "partial_50" | "full_cod"
  prepaidDiscountPercent: number
  freeShippingThreshold: number
  standardShippingFee: number
  currencyCode?: string
}): CheckoutPricingResult {
  const {
    itemNets,
    paymentMode,
    prepaidDiscountPercent,
    freeShippingThreshold,
    standardShippingFee,
    currencyCode = "inr",
  } = params

  const isInr = String(currencyCode || "inr").toLowerCase() === "inr"
  const netProductTotal = Number(
    itemNets.reduce((sum, e) => sum + Math.max(0, e.net), 0).toFixed(4)
  )
  const prepaidPct = Math.max(0, prepaidDiscountPercent) / 100

  let prepaidDiscount = 0
  let roundOffDiscount = 0
  let prepaidAdjustments: CheckoutAdjustmentSpec[] = []
  let roundOffAdjustments: CheckoutAdjustmentSpec[] = []

  if (paymentMode === "prepaid" && netProductTotal > 0 && prepaidPct > 0) {
    if (isInr) {
      const targetNet = Math.round(netProductTotal * (1 - prepaidPct))
      prepaidDiscount = Math.max(0, Number((netProductTotal - targetNet).toFixed(4)))
    } else {
      prepaidDiscount = Math.max(0, Number((netProductTotal * prepaidPct).toFixed(2)))
    }
    prepaidAdjustments = distributeAdjustment(itemNets, prepaidDiscount)
  } else if (isInr && netProductTotal > 0) {
    const frac = Number((netProductTotal - Math.floor(netProductTotal)).toFixed(4))
    if (frac > 0.0001) {
      roundOffDiscount = frac
      roundOffAdjustments = distributeAdjustment(itemNets, roundOffDiscount)
    }
  }

  const netPayableItems = isInr
    ? Math.max(0, Math.round(netProductTotal - prepaidDiscount - roundOffDiscount))
    : Math.max(0, Number((netProductTotal - prepaidDiscount).toFixed(2)))
  const targetShippingAmount =
    netPayableItems >= freeShippingThreshold ? 0 : standardShippingFee

  return {
    netProductTotal,
    prepaidDiscount,
    roundOffDiscount,
    netPayableItems,
    targetShippingAmount,
    prepaidAdjustments,
    roundOffAdjustments,
  }
}
