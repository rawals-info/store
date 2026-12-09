import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import {
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
} from "@medusajs/core-flows"
import {
  buildManualTrackingUrl,
  formatCourierName,
  sanitizeTrackingCandidate,
} from "../../../../../util/tracking-and-email-helpers"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id
  const body = (req.body || {}) as {
    courier_code?: string
    tracking_number?: string
    tracking_url?: string
    notify_customer?: boolean
  }

  const courierCode = String(body.courier_code || "dtdc").trim().toLowerCase()
  const trackingNumber = sanitizeTrackingCandidate(body.tracking_number)
  if (!trackingNumber) {
    return res.status(400).json({ error: "Please enter a valid AWB / Tracking Number (cannot be empty or '#')." })
  }

  const trackingUrl = buildManualTrackingUrl(courierCode, trackingNumber, body.tracking_url)
  const courierName = formatCourierName(courierCode)
  const notifyCustomer = body.notify_customer !== false

  try {
    const query = req.scope.resolve("query") as any
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "metadata", "items.*", "fulfillments.*", "fulfillments.items.*"],
      filters: { id: orderId },
    })

    const order = orders?.[0]
    if (!order) {
      return res.status(404).json({ error: `Order ${orderId} not found` })
    }

    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    const meta = (order.metadata || {}) as Record<string, any>

    // Save courier metadata BEFORE shipment.created fires so email/WhatsApp subscribers read it immediately
    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        shipping_provider: "manual",
        manual_courier: courierCode,
        manual_courier_name: courierName,
        manual_waybill: trackingNumber,
        manual_tracking_url: trackingUrl,
        manual_shipped_at: new Date().toISOString(),
      },
    })

    const fulfillments: any[] = Array.isArray(order.fulfillments) ? order.fulfillments : []
    const pendingFulfillment = fulfillments.find((f) => !f.shipped_at && !f.canceled_at)

    const orderItemsToFulfill = (order.items || [])
      .filter(
        (i: any) =>
          i?.id &&
          Number(i.quantity) > 0 &&
          !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
      )
      .map((i: any) => ({ id: i.id, quantity: Number(i.quantity) }))

    let fulfillmentId: string | undefined = pendingFulfillment?.id

    if (!fulfillmentId) {
      if (orderItemsToFulfill.length === 0) {
        return res.status(400).json({ error: "No shippable items found on this order." })
      }
      const stockLocationService = req.scope.resolve(Modules.STOCK_LOCATION) as any
      const locations = await stockLocationService.listStockLocations({}, { take: 1 })
      const locationId = locations?.[0]?.id

      const { result: createdFulfillment } = await createOrderFulfillmentWorkflow(req.scope).run({
        input: {
          order_id: order.id,
          location_id: locationId,
          items: orderItemsToFulfill,
        },
      })
      fulfillmentId = createdFulfillment?.id
    }

    if (!fulfillmentId) {
      return res.status(500).json({ error: "Failed to create or locate fulfillment for shipment." })
    }

    const shipmentItems =
      pendingFulfillment?.items && pendingFulfillment.items.length > 0
        ? pendingFulfillment.items.map((fi: any) => ({
            id: fi.line_item_id || fi.item_id || fi.id,
            quantity: Number(fi.quantity),
          }))
        : orderItemsToFulfill

    await createOrderShipmentWorkflow(req.scope).run({
      input: {
        order_id: order.id,
        fulfillment_id: fulfillmentId,
        items: shipmentItems,
        no_notification: !notifyCustomer,
        labels: [
          {
            tracking_number: trackingNumber,
            tracking_url: trackingUrl,
            label_url: trackingUrl,
          },
        ],
      },
    })

    return res.json({
      ok: true,
      order_id: order.id,
      fulfillment_id: fulfillmentId,
      courier_code: courierCode,
      courier_name: courierName,
      tracking_number: trackingNumber,
      tracking_url: trackingUrl,
      notified: notifyCustomer,
    })
  } catch (err: any) {
    console.error("[ManualShip] Error marking order shipped:", err)
    return res.status(500).json({ error: err?.message || "Failed to mark order shipped" })
  }
}
