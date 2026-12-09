import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import axios from "axios"
import { sendRefundConfirmationEmail } from "../../../../../subscribers/order-refunded-email"

export function validateRefundAmountInr(rawAmount: unknown): {
  valid: boolean
  amountInr: number
  paise: number
  error?: string
} {
  const num = Number(rawAmount)
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, amountInr: 0, paise: 0, error: "Refund amount must be greater than ₹0." }
  }
  const paise = Math.round(num * 100)
  if (paise < 100) {
    return { valid: false, amountInr: 0, paise: 0, error: "Minimum Razorpay refund amount is ₹1.00." }
  }
  return { valid: true, amountInr: paise / 100, paise }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id
  const body = (req.body || {}) as {
    amount_inr?: number | string
    reason?: string
    notify_customer?: boolean
  }

  const check = validateRefundAmountInr(body.amount_inr)
  if (!check.valid) {
    return res.status(400).json({ error: check.error })
  }

  const keyId = process.env.RAZORPAY_ID || process.env.RAZORPAY_TEST_KEY_ID || ""
  const keySecret = process.env.RAZORPAY_SECRET || process.env.RAZORPAY_TEST_KEY_SECRET || ""
  if (!keyId || !keySecret) {
    return res.status(500).json({ error: "Razorpay API credentials are not configured on the backend." })
  }

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`

  try {
    const query = req.scope.resolve("query") as any
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "email",
        "total",
        "metadata",
        "shipping_address.first_name",
        "payment_collections.payments.*",
      ],
      filters: { id: orderId },
    })

    const order = orders?.[0]
    if (!order) {
      return res.status(404).json({ error: `Order ${orderId} not found` })
    }

    const meta = (order.metadata || {}) as Record<string, any>
    const payments: any[] = (order.payment_collections || []).flatMap((pc: any) => pc?.payments || [])
    const rzpCandidate = payments.find(
      (p: any) =>
        String(p?.provider_id || "").includes("razorpay") ||
        Boolean(p?.data?.razorpay_payment_id) ||
        Boolean(p?.data?.razorpayOrder?.id)
    )

    const pData = (rzpCandidate?.data || {}) as Record<string, any>
    let rzpPaymentId: string | undefined =
      pData.razorpay_payment_id ||
      (typeof pData.id === "string" && pData.id.startsWith("pay_") ? pData.id : undefined) ||
      (typeof meta.converted_razorpay_payment_id === "string" ? meta.converted_razorpay_payment_id : undefined)

    const rzpOrderId: string | undefined =
      pData.razorpayOrder?.id || pData.order_id || meta.converted_razorpay_order_id

    if (!rzpPaymentId && rzpOrderId) {
      const { data: orderPayments } = await axios.get(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(rzpOrderId)}/payments`,
        { headers: { Authorization: authHeader }, timeout: 10000 }
      )
      const captured = (orderPayments?.items || []).find((p: any) => p.status === "captured")
      rzpPaymentId = captured?.id
    }

    if (!rzpPaymentId) {
      return res.status(400).json({ error: "No captured Razorpay payment ID found for this order." })
    }

    // Verify live captured & remaining refundable balance in Razorpay
    const { data: rzpPayment } = await axios.get(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`,
      { headers: { Authorization: authHeader }, timeout: 10000 }
    )

    if (rzpPayment?.status !== "captured") {
      return res.status(400).json({
        error: `Razorpay payment ${rzpPaymentId} has status "${rzpPayment?.status}" (must be captured to refund).`,
      })
    }

    const totalCapturedPaise = Number(rzpPayment.amount || 0)
    const alreadyRefundedPaise = Number(rzpPayment.amount_refunded || 0)
    const remainingPaise = Math.max(0, totalCapturedPaise - alreadyRefundedPaise)

    if (check.paise > remainingPaise) {
      return res.status(400).json({
        error: `Cannot refund ₹${check.amountInr.toFixed(2)}. Remaining refundable balance in Razorpay is ₹${(remainingPaise / 100).toFixed(2)}.`,
      })
    }

    const reason = String(body.reason || "Admin partial/goodwill refund").trim().slice(0, 200)
    const { data: rzpRefund } = await axios.post(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}/refund`,
      {
        amount: check.paise,
        speed: "normal",
        notes: {
          order_id: order.id,
          order_number: `#${order.display_id || order.id}`,
          reason,
        },
      },
      { headers: { Authorization: authHeader }, timeout: 15000 }
    )

    const existingRefunds: any[] = Array.isArray(meta.manual_refunds) ? meta.manual_refunds : []
    const newRefundRecord = {
      refund_id: rzpRefund?.id,
      payment_id: rzpPaymentId,
      amount_inr: check.amountInr,
      reason,
      status: rzpRefund?.status || "processed",
      created_at: new Date().toISOString(),
    }
    const updatedRefunds = [...existingRefunds, newRefundRecord]
    const totalRefundedInr = Number(
      updatedRefunds.reduce((sum, r) => sum + Number(r.amount_inr || 0), 0).toFixed(2)
    )

    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        manual_refunds: updatedRefunds,
        manual_refund_total_inr: totalRefundedInr,
      },
    })

    const notifyCustomer = body.notify_customer !== false
    if (notifyCustomer && order.email) {
      const customerName =
        order.shipping_address?.first_name || order.email.split("@")[0] || "Valued Customer"
      try {
        await sendRefundConfirmationEmail({
          email: order.email,
          customerName,
          displayId: order.display_id || order.id,
          refundAmountInr: check.amountInr,
          paidTotalInr: totalCapturedPaise / 100,
          refundId: rzpRefund?.id,
          reason,
        })
      } catch (emailErr) {
        console.warn("[RazorpayRefund] Refund succeeded but email notification failed:", emailErr)
      }
    }

    return res.json({
      ok: true,
      refund_id: rzpRefund?.id,
      payment_id: rzpPaymentId,
      amount_inr: check.amountInr,
      total_captured_inr: totalCapturedPaise / 100,
      remaining_refundable_inr: (remainingPaise - check.paise) / 100,
      notified: notifyCustomer && Boolean(order.email),
    })
  } catch (err: any) {
    const rzpMsg = err?.response?.data?.error?.description || err?.response?.data?.error?.reason
    console.error("[RazorpayRefund] Error issuing refund:", rzpMsg || err)
    return res.status(err?.response?.status >= 400 && err?.response?.status < 500 ? 400 : 500).json({
      error: rzpMsg || err?.message || "Failed to issue Razorpay refund",
    })
  }
}
