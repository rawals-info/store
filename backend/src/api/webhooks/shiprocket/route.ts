import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { markOrderFulfillmentAsDeliveredWorkflow } from "@medusajs/core-flows"
import { appendAuditLog } from "../../../util/checkout-settings"
import { isOutForDeliveryStatus, sendOutForDeliveryEmail } from "../../../util/order-notifications"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const configuredSecret = process.env.SHIPROCKET_WEBHOOK_SECRET
  if (configuredSecret) {
    const incomingSecret = (req.headers["x-api-key"] as string) || (req.query?.secret as string) || ""
    if (incomingSecret !== configuredSecret) {
      return res.status(401).json({ error: "Unauthorized Shiprocket webhook" })
    }
  }

  try {
    const body = (req.body || {}) as any
    const waybill = body?.awb || body?.awb_code
    const status = body?.current_status || body?.shipment_status || ""
    const location = body?.scans?.[0]?.location || body?.current_timestamp || ""

    if (!waybill || !status) {
      return res.status(200).json({ status: "ignored_missing_fields" })
    }

    const query = req.scope.resolve("query")
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)

    let matched: any = null
    const pageSize = 250
    for (let skip = 0; skip < 2500; skip += pageSize) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "metadata", "fulfillments.id", "fulfillments.delivered_at"],
        pagination: { take: pageSize, skip, order: { created_at: "DESC" } },
      })
      if (!orders || orders.length === 0) break
      matched = orders.find((o: any) => o?.metadata?.shiprocket_waybill === waybill)
      if (matched || orders.length < pageSize) break
    }

    if (matched) {
      const edd = body?.etd || body?.edd || null
      await orderService.updateOrders(matched.id, {
        metadata: {
          ...(matched.metadata || {}),
          shiprocket_status: status,
          shiprocket_last_location: location,
          shiprocket_last_sync: new Date().toISOString(),
          ...(edd ? { estimated_delivery: String(edd) } : {}),
        },
      })

      if (isOutForDeliveryStatus(status)) {
        await sendOutForDeliveryEmail(req.scope, matched.id, {
          courierName: matched.metadata?.shiprocket_courier || "Shiprocket Express",
          waybill,
          trackingUrl:
            matched.metadata?.shiprocket_tracking_url ||
            `https://shiprocket.co/tracking/${waybill}`,
          location,
        })
      }

      if (String(status).toLowerCase() === "delivered") {
        const fulId = matched.metadata?.delhivery_fulfillment_id || matched.fulfillments?.[0]?.id
        const alreadyDelivered = Boolean(matched.fulfillments?.[0]?.delivered_at)
        if (fulId && !alreadyDelivered) {
          try {
            await markOrderFulfillmentAsDeliveredWorkflow(req.scope).run({
              input: { orderId: matched.id, fulfillmentId: String(fulId) },
            })
          } catch (delivErr: any) {
            console.warn("[Shiprocket Webhook] markDelivered warning:", delivErr?.message || delivErr)
          }
        }
      }
    }

    await appendAuditLog(req.scope, {
      category: "shiprocket_webhook",
      action: `Shiprocket Scan: ${status}`,
      status: String(status).toLowerCase().includes("rto") ? "warning" : "success",
      order_id: matched?.id,
      waybill,
      detail: `Location: ${location || "N/A"}`,
    })

    return res.status(200).json({ status: "ok", waybill, shiprocket_status: status, order_id: matched?.id || null })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Shiprocket webhook error" })
  }
}
