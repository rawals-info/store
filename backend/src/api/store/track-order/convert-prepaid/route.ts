import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import axios from "axios"
import {
  computePrepaidConversionOffer,
  getRazorpayCredentials,
  orderMatchesContact,
} from "../../../../util/cod-prepaid"

/**
 * POST /store/track-order/convert-prepaid
 * Creates a Razorpay order for the discounted prepaid amount on an unshipped COD order.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { order_id, contact } = (req.body || {}) as {
    order_id?: string
    contact?: string
  }

  if (!order_id || !contact) {
    return res.status(400).json({ error: "order_id and contact are required." })
  }

  const { keyId, keySecret } = getRazorpayCredentials()
  if (!keyId || !keySecret) {
    return res.status(500).json({ error: "Online payment is temporarily unavailable." })
  }

  try {
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    const order: any = await orderService.retrieveOrder(order_id, {
      relations: ["items", "shipping_address", "fulfillments"],
    })

    if (!order || !orderMatchesContact(order, contact)) {
      return res.status(403).json({ error: "Order verification failed." })
    }

    const meta = (order.metadata || {}) as Record<string, any>
    const hasWaybill = Boolean(meta.delhivery_waybill || meta.shiprocket_waybill)
    const fStatus = String(order.fulfillment_status || "").toLowerCase()
    const isUnshipped = !hasWaybill && fStatus !== "shipped" && fStatus !== "delivered"

    const offer = await computePrepaidConversionOffer(
      req.scope,
      order,
      isUnshipped ? 1 : 2
    )
    if (!offer) {
      return res.status(400).json({
        error: "This order is no longer eligible for prepaid conversion.",
      })
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64")
    const amountPaise = Math.round(offer.payable_now * 100)

    const { data: rzpOrder } = await axios.post(
      "https://api.razorpay.com/v1/orders",
      {
        amount: amountPaise,
        currency: "INR",
        receipt: `prepaid_${order.display_id || order.id.slice(-8)}`,
        notes: {
          order_id: order.id,
          display_id: String(order.display_id || ""),
          action: "convert_cod_to_prepaid",
        },
      },
      {
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    )

    return res.status(200).json({
      key_id: keyId,
      razorpay_order_id: rzpOrder.id,
      amount_paise: amountPaise,
      ...offer,
    })
  } catch (err: any) {
    console.error("[convert-prepaid] Error:", err?.response?.data || err?.message)
    return res.status(500).json({ error: "Could not start online payment. Please try again." })
  }
}
