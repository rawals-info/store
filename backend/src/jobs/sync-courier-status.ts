import { MedusaContainer, IOrderModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { markOrderFulfillmentAsDeliveredWorkflow } from "@medusajs/core-flows"
import { trackDelhiveryShipment } from "../util/delhivery"
import { trackShiprocketShipment } from "../util/shiprocket"
import { isOutForDeliveryStatus, sendOutForDeliveryEmail } from "../util/order-notifications"

/**
 * Polls Delhivery and Shiprocket for open shipped orders every 30 minutes so
 * Out-for-Delivery emails and Delivered fulfillment status stay in sync even if
 * a courier webhook push is missed or misconfigured.
 */
export default async function syncCourierStatusJob(container: MedusaContainer) {
  const logger = container.resolve("logger")
  const query = container.resolve("query")
  const orderService = container.resolve<IOrderModuleService>(Modules.ORDER)

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "metadata",
      "created_at",
      "fulfillments.id",
      "fulfillments.delivered_at",
      "fulfillments.canceled_at",
    ],
    filters: {
      created_at: { $gte: thirtyDaysAgo },
    },
    pagination: { take: 100, order: { created_at: "DESC" } },
  })

  const candidates = (orders || []).filter((o: any) => {
    if (!o || o.status === "canceled") return false
    const meta = (o.metadata || {}) as Record<string, any>
    const hasWaybill = Boolean(meta.delhivery_waybill || meta.shiprocket_waybill)
    if (!hasWaybill) return false
    const activeFul = (o.fulfillments || []).find((f: any) => !f.canceled_at)
    return !activeFul?.delivered_at
  })

  if (candidates.length === 0) return

  let updated = 0
  let deliveredCount = 0

  for (const order of candidates) {
    const meta = (order.metadata || {}) as Record<string, any>
    const isShiprocket =
      meta.shipping_provider === "shiprocket" || Boolean(meta.shiprocket_waybill)
    const waybill = String(
      (isShiprocket ? meta.shiprocket_waybill : meta.delhivery_waybill) ||
        meta.shiprocket_waybill ||
        meta.delhivery_waybill ||
        ""
    )
    if (!waybill) continue

    try {
      const live: any = isShiprocket
        ? await trackShiprocketShipment(waybill)
        : await trackDelhiveryShipment(waybill)

      if (!live || live.mock) continue

      const status = String(live.status || "")
      const location = String(live.status_location || "")
      const edd = live.expected_delivery_date ? String(live.expected_delivery_date) : meta.estimated_delivery || null
      const scans = Array.isArray(live.scans) && live.scans.length > 0 ? live.scans.slice(0, 6) : meta.tracking_scans

      const patch = isShiprocket
        ? {
            shiprocket_status: status,
            shiprocket_last_location: location,
            shiprocket_last_sync: new Date().toISOString(),
          }
        : {
            delhivery_status: status,
            delhivery_last_location: location,
            delhivery_last_sync: new Date().toISOString(),
          }

      await orderService.updateOrders(order.id, {
        metadata: {
          ...meta,
          ...patch,
          ...(edd ? { estimated_delivery: edd } : {}),
          ...(scans ? { tracking_scans: scans } : {}),
        },
      })
      updated++

      if (isOutForDeliveryStatus(status)) {
        await sendOutForDeliveryEmail(container, order.id, {
          courierName: isShiprocket
            ? meta.shiprocket_courier || "Shiprocket Express"
            : "Delhivery Air",
          waybill,
          trackingUrl: isShiprocket
            ? meta.shiprocket_tracking_url || `https://shiprocket.co/tracking/${waybill}`
            : meta.delhivery_tracking_url || `https://www.delhivery.com/track/package/${waybill}`,
          location,
        })
      }

      if (status.toLowerCase() === "delivered") {
        const activeFul = (order.fulfillments || []).find((f: any) => !f.canceled_at)
        const fulId = meta.delhivery_fulfillment_id || activeFul?.id
        if (fulId && !activeFul?.delivered_at) {
          await markOrderFulfillmentAsDeliveredWorkflow(container).run({
            input: {
              orderId: order.id,
              fulfillmentId: String(fulId),
            },
          })
          deliveredCount++
        }
      }
    } catch (err: any) {
      logger.warn(`[syncCourierStatusJob] Failed for order #${(order as any).display_id || order.id}: ${err?.message || err}`)
    }
  }

  logger.info(
    `[syncCourierStatusJob] Checked ${candidates.length} open shipments: updated ${updated}, marked delivered ${deliveredCount}.`
  )
}

export const config = {
  name: "sync-courier-status",
  schedule: "*/30 * * * *",
}
