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
