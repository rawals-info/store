import crypto from "crypto"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { appendAuditLog } from "../../../../util/checkout-settings"
import {
  computePrepaidConversionOffer,
  getRazorpayCredentials,
  orderMatchesContact,
} from "../../../../util/cod-prepaid"
import { sendPrepaidConvertedNotifications } from "../../../../util/order-notifications"

/**
 * POST /store/track-order/verify-prepaid
 * Verifies Razorpay signature and converts an unshipped COD order to Prepaid.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const {
    order_id,
    contact,
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
  } = (req.body || {}) as Record<string, string>

  if (!order_id || !contact || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: "Missing payment verification fields." })
  }

  const { keySecret } = getRazorpayCredentials()
  if (!keySecret) {
    return res.status(500).json({ error: "Payment verification unavailable." })
  }

  const expectedSig = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest("hex")

  if (expectedSig !== razorpay_signature) {
    return res.status(400).json({ error: "Invalid payment signature." })
  }

  try {
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    const order: any = await orderService.retrieveOrder(order_id, {
      relations: ["items", "shipping_address"],
    })

    if (!order || !orderMatchesContact(order, contact)) {
      return res.status(403).json({ error: "Order verification failed." })
    }

    const meta = (order.metadata || {}) as Record<string, any>
    if (meta.converted_to_prepaid_at) {
      return res.status(200).json({ status: "already_converted" })
    }

    const offer = await computePrepaidConversionOffer(req.scope, order, 1)
    const paidAmount = offer ? offer.payable_now : Number(meta.cod_balance_due || 0)

    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        payment_split_mode: "prepaid",
        cod_balance_due: 0,
        cod_fee: 0,
        advance_paid: Number(meta.advance_paid || 0) + paidAmount,
        online_paid_now: Number(meta.online_paid_now || 0) + paidAmount,
        converted_to_prepaid_at: new Date().toISOString(),
        converted_razorpay_order_id: razorpay_order_id,
        converted_razorpay_payment_id: razorpay_payment_id,
        cod_fee_waived: offer?.cod_fee_saved || 0,
        prepaid_discount_applied: offer?.prepaid_discount || 0,
      },
    })

    await sendPrepaidConvertedNotifications(req.scope, order, {
      paidAmount,
      totalSavings: offer?.total_savings || 0,
      razorpayPaymentId: razorpay_payment_id,
    })

    await appendAuditLog(req.scope, {
      category: "settings",
      action: `Order #${order.display_id} converted COD → Prepaid`,
      status: "success",
      order_id: order.id,
      detail: `Paid ₹${paidAmount} online via Razorpay (${razorpay_payment_id}). Saved ₹${offer?.total_savings || 0}.`,
    })

    return res.status(200).json({
      status: "converted",
      paid_amount: paidAmount,
      total_savings: offer?.total_savings || 0,
    })
  } catch (err: any) {
    console.error("[verify-prepaid] Error:", err?.message)
    return res.status(500).json({ error: "Payment verified, but order update failed. Contact support." })
  }
}
