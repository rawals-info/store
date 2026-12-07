import { getCheckoutSettings } from "./checkout-settings"

export interface PrepaidOffer {
  eligible: boolean
  payable_now: number
  cod_fee_saved: number
  prepaid_discount: number
  total_savings: number
  discount_percent: number
}

/**
 * Computes the exact savings and online payable amount if a customer converts
 * an unshipped COD / Partial-COD order to 100% Prepaid before dispatch.
 */
export async function computePrepaidConversionOffer(
  container: any,
  order: {
    status?: string
    fulfillment_status?: string
    metadata?: Record<string, any>
    items?: any[]
  },
  milestoneStep: number
): Promise<PrepaidOffer | null> {
  const meta = (order.metadata || {}) as Record<string, any>
  const codDue = Number(meta.cod_balance_due || 0)

  if (
    codDue <= 0 ||
    milestoneStep !== 1 ||
    order.status === "canceled" ||
    meta.converted_to_prepaid_at
  ) {
    return null
  }

  const settings = await getCheckoutSettings(container)
  const splitMode = String(meta.payment_split_mode || "full_cod")
  const codFeeSaved = Math.max(0, Math.round(Number(meta.cod_fee || 0)))
  const discountPercent = Number(settings.prepaid_discount_percent || 0)

  let prepaidDiscount = 0
  if (splitMode === "full_cod" && discountPercent > 0) {
    const productSubtotal = (order.items || [])
      .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
      .reduce(
        (sum: number, i: any) =>
          sum + Number(i.unit_price || 0) * Math.max(1, Number(i.quantity || 1)),
        0
      )
    prepaidDiscount = Math.max(0, Math.round((productSubtotal * discountPercent) / 100))
  }

  const totalSavings = codFeeSaved + prepaidDiscount
  const payableNow = Math.max(1, Math.round(codDue - totalSavings))

  return {
    eligible: true,
    payable_now: payableNow,
    cod_fee_saved: codFeeSaved,
    prepaid_discount: prepaidDiscount,
    total_savings: totalSavings,
    discount_percent: splitMode === "full_cod" ? discountPercent : 0,
  }
}

export function getRazorpayCredentials(): { keyId: string; keySecret: string } {
  const keyId =
    process.env.RAZORPAY_ID || process.env.RAZORPAY_TEST_KEY_ID || ""
  const keySecret =
    process.env.RAZORPAY_SECRET || process.env.RAZORPAY_TEST_KEY_SECRET || ""
  return { keyId, keySecret }
}

export function normalizeContact(raw: string): {
  trimmed: string
  isEmail: boolean
  phone10: string
} {
  const trimmed = String(raw || "").trim()
  const isEmail = trimmed.includes("@")
  const digits = trimmed.replace(/\D/g, "")
  const phone10 = !isEmail && digits.length >= 10 ? digits.slice(-10) : ""
  return { trimmed, isEmail, phone10 }
}

export function orderMatchesContact(order: any, rawContact: string): boolean {
  const { trimmed, isEmail, phone10 } = normalizeContact(rawContact)
  if (!trimmed) return false
  if (isEmail) {
    return String(order?.email || "").toLowerCase() === trimmed.toLowerCase()
  }
  if (!phone10) return false
  const orderPhone = String(order?.shipping_address?.phone || "").replace(/\D/g, "").slice(-10)
  return orderPhone === phone10
}
