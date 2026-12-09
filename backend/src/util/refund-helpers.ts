export interface RefundBalanceInput {
  capturedAmount: number
  medusaRefunds?: Array<{ amount?: number | string | null }> | null
  manualRefundTotalInr?: number | string | null
}

export function computeRemainingRefundable(input: RefundBalanceInput): {
  capturedAmount: number
  alreadyRefunded: number
  remainingRefundable: number
} {
  const captured = Math.max(0, Number(input.capturedAmount || 0))
  const medusaRefunded = (input.medusaRefunds || []).reduce(
    (sum, r) => sum + Math.max(0, Number(r?.amount || 0)),
    0
  )
  const manualRefunded = Math.max(0, Number(input.manualRefundTotalInr || 0))
  const alreadyRefunded = Number((medusaRefunded + manualRefunded).toFixed(2))
  const remainingRefundable = Number(Math.max(0, captured - alreadyRefunded).toFixed(2))
  return { capturedAmount: captured, alreadyRefunded, remainingRefundable }
}

export function validateRefundRequest(
  requestedAmount: unknown,
  balance: { capturedAmount: number; alreadyRefunded: number; remainingRefundable: number }
): { valid: boolean; amount: number; error?: string } {
  const amt = Number(requestedAmount)
  if (!Number.isFinite(amt) || amt <= 0) {
    return { valid: false, amount: 0, error: "Refund amount must be greater than ₹0." }
  }
  const rounded = Number(amt.toFixed(2))
  if (balance.remainingRefundable <= 0) {
    return {
      valid: false,
      amount: 0,
      error: `Payment is already fully refunded (₹${balance.alreadyRefunded.toFixed(2)} of ₹${balance.capturedAmount.toFixed(2)}).`,
    }
  }
  if (rounded > balance.remainingRefundable + 0.001) {
    return {
      valid: false,
      amount: 0,
      error: `Cannot refund ₹${rounded.toFixed(2)}. Remaining refundable balance is ₹${balance.remainingRefundable.toFixed(2)} (already refunded ₹${balance.alreadyRefunded.toFixed(2)}).`,
    }
  }
  return { valid: true, amount: rounded }
}

export type CancelPaymentSummaryKind =
  | "partial_refunded"
  | "full_refunded"
  | "prepaid_pending_review"
  | "partial_cod_pending_review"
  | "cod_unpaid"

export interface CancelPaymentSummary {
  kind: CancelPaymentSummaryKind
  capturedAmount: number
  refundedAmount: number
  unpaidBalance: number
}

export function resolveCancelPaymentSummary(input: {
  capturedTotal: number
  medusaRefundedTotal?: number
  manualRefundTotalInr?: number | string | null
  orderTotal: number
  isPartialCod: boolean
}): CancelPaymentSummary {
  const captured = Math.max(0, Number(input.capturedTotal || 0))
  const orderTotal = Math.max(0, Number(input.orderTotal || 0))
  const refunded = Number(
    (
      Math.max(0, Number(input.medusaRefundedTotal || 0)) +
      Math.max(0, Number(input.manualRefundTotalInr || 0))
    ).toFixed(2)
  )

  if (captured <= 0) {
    return {
      kind: "cod_unpaid",
      capturedAmount: 0,
      refundedAmount: 0,
      unpaidBalance: orderTotal,
    }
  }

  if (refunded > 0) {
    if (refunded >= captured - 0.5) {
      return {
        kind: "full_refunded",
        capturedAmount: captured,
        refundedAmount: captured,
        unpaidBalance: 0,
      }
    }
    return {
      kind: "partial_refunded",
      capturedAmount: captured,
      refundedAmount: refunded,
      unpaidBalance: Math.max(0, Number((orderTotal - captured).toFixed(2))),
    }
  }

  if (input.isPartialCod) {
    return {
      kind: "partial_cod_pending_review",
      capturedAmount: captured,
      refundedAmount: 0,
      unpaidBalance: Math.max(0, Number((orderTotal - captured).toFixed(2))),
    }
  }

  return {
    kind: "prepaid_pending_review",
    capturedAmount: captured,
    refundedAmount: 0,
    unpaidBalance: 0,
  }
}

function toFiniteNumber(val: unknown): number {
  if (val == null) return 0
  if (typeof val === "number") return Number.isFinite(val) ? val : 0
  if (typeof val === "string") {
    const n = parseFloat(val)
    return Number.isFinite(n) ? n : 0
  }
  if (typeof (val as any).toNumber === "function") return Number((val as any).toNumber()) || 0
  if (typeof (val as any).value !== "undefined") return Number((val as any).value) || 0
  const n = Number(val)
  return Number.isFinite(n) ? n : 0
}

export function extractOrderPaymentAndRefundTotals(order: any): {
  capturedTotal: number
  medusaRefundedTotal: number
} {
  let capturedTotal = 0
  let medusaRefundedTotal = 0

  const pCols = Array.isArray(order?.payment_collections) ? order.payment_collections : []
  for (const pCol of pCols) {
    const payments = Array.isArray(pCol?.payments) ? pCol.payments : []
    for (const p of payments) {
      const isCodProvider = String(p?.provider_id || "").includes("taj-cod")
      if (isCodProvider) continue

      const status = String(p?.status || "").toLowerCase()
      const hasRefunds = Array.isArray(p?.refunds) && p.refunds.length > 0
      const hasCaptures = Array.isArray(p?.captures) && p.captures.length > 0
      const capturedAmt = toFiniteNumber(p?.captured_amount)
      const isPaidOrRefunded =
        status === "captured" ||
        status === "refunded" ||
        status === "partially_refunded" ||
        hasRefunds ||
        hasCaptures ||
        capturedAmt > 0

      if (!isPaidOrRefunded) continue

      capturedTotal += capturedAmt > 0 ? capturedAmt : toFiniteNumber(p?.amount)
      if (Array.isArray(p?.refunds)) {
        for (const r of p.refunds) {
          medusaRefundedTotal += toFiniteNumber(r?.amount)
        }
      }
    }
  }

  const meta = (order?.metadata || {}) as Record<string, any>
  if (capturedTotal === 0 && meta.converted_to_prepaid_at && Number(meta.online_paid_now || 0) > 0) {
    capturedTotal = toFiniteNumber(meta.online_paid_now)
  }
  if (capturedTotal === 0 && meta.payment_split_mode !== "full_cod" && order?.summary?.paid_total != null) {
    capturedTotal = toFiniteNumber(order.summary.paid_total)
  }

  return {
    capturedTotal: Number(capturedTotal.toFixed(2)),
    medusaRefundedTotal: Number(medusaRefundedTotal.toFixed(2)),
  }
}
