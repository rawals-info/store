import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { markOrderFulfillmentAsDeliveredWorkflow } from "@medusajs/core-flows"
import { appendAuditLog } from "../../../util/checkout-settings"
import { isOutForDeliveryStatus, sendOutForDeliveryEmail } from "../../../util/order-notifications"

/**
 * POST /webhooks/delhivery
 * Receives real-time shipment scan status updates from Delhivery Push Webhook.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const configuredSecret = process.env.DELHIVERY_WEBHOOK_SECRET
  if (configuredSecret) {
    const incomingSecret =
      (req.headers["x-delhivery-secret"] as string) ||
      (req.query?.secret as string) ||
      ""
    if (incomingSecret !== configuredSecret) {
      return res.status(401).json({ error: "Unauthorized webhook request" })
    }
  }

  try {
    const body = (req.body || {}) as any
    const shipment = body?.Shipment || body?.shipment || body
    const waybill = shipment?.AWB || shipment?.waybill || body?.waybill
    const status = shipment?.Status?.Status || shipment?.status || body?.status
    const statusLocation = shipment?.Status?.StatusLocation || ""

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
      matched = orders.find((o: any) => o?.metadata?.delhivery_waybill === waybill)
      if (matched || orders.length < pageSize) break
    }

    if (matched) {
      const edd = shipment?.ExpectedDeliveryDate || body?.ExpectedDeliveryDate || null
      await orderService.updateOrders(matched.id, {
        metadata: {
          ...(matched.metadata || {}),
          delhivery_status: status,
          delhivery_last_location: statusLocation,
          delhivery_last_sync: new Date().toISOString(),
          ...(edd ? { estimated_delivery: String(edd) } : {}),
        },
      })

      if (isOutForDeliveryStatus(status)) {
        await sendOutForDeliveryEmail(req.scope, matched.id, {
          courierName: "Delhivery Air",
          waybill,
          trackingUrl:
            matched.metadata?.delhivery_tracking_url ||
            `https://www.delhivery.com/track/package/${waybill}`,
          location: statusLocation,
        })
      }

      // Auto-mark Medusa fulfillment as Delivered when Delhivery reports Delivered
      if (String(status).toLowerCase() === "delivered") {
        const fulId =
          matched.metadata?.delhivery_fulfillment_id ||
          matched.fulfillments?.[0]?.id
        const alreadyDelivered = Boolean(matched.fulfillments?.[0]?.delivered_at)
        if (fulId && !alreadyDelivered) {
          try {
            await markOrderFulfillmentAsDeliveredWorkflow(req.scope).run({
              input: {
                orderId: matched.id,
                fulfillmentId: String(fulId),
              },
            })
          } catch (delivErr: any) {
            console.warn("[Delhivery Webhook] markDelivered warning:", delivErr?.message || delivErr)
          }
        }
      }
    }

    await appendAuditLog(req.scope, {
      category: "webhook",
      action: `Delhivery Scan: ${status}`,
      status: String(status).toLowerCase().includes("rto") ? "warning" : "success",
      order_id: matched?.id,
      waybill,
      detail: `Location: ${statusLocation || "N/A"}`,
    })

    return res.status(200).json({
      status: "ok",
      waybill,
      delhivery_status: status,
      order_id: matched?.id || null,
    })
  } catch (err: any) {
    console.error("[Delhivery Webhook] Error:", err)
    return res.status(500).json({ error: err.message })
  }
}
