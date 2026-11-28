import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { createOrderFulfillmentWorkflow, createOrderShipmentWorkflow } from "@medusajs/core-flows"
import { createShiprocketShipment } from "../../../../util/shiprocket"
import { appendAuditLog } from "../../../../util/checkout-settings"

function toNumber(val: any): number {
  if (val == null) return 0
  if (typeof val === "number") return val
  if (typeof val === "string") return parseFloat(val) || 0
  if (typeof val.toNumber === "function") return val.toNumber()
  if (typeof val.value !== "undefined") return Number(val.value) || 0
  return Number(val) || 0
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const {
    order_id,
    weight_grams = 500,
    length_cm = 20,
    breadth_cm = 15,
    height_cm = 10,
    courier_id,
    pickup_location,
    force_remanifest = false,
  } = (req.body || {}) as any

  if (!order_id) {
    return res.status(400).json({ error: "order_id is required" })
  }

  try {
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    const query = req.scope.resolve("query") as any
    const { data: orderGraph } = await query.graph({
      entity: "order",
      filters: { id: order_id },
      fields: [
        "id",
        "display_id",
        "created_at",
        "total",
        "email",
        "metadata",
        "fulfillment_status",
        "items.*",
        "shipping_address.*",
        "fulfillments.id",
        "fulfillments.delivered_at",
        "fulfillments.shipped_at",
        "fulfillments.canceled_at",
      ],
    })
    const order: any = orderGraph?.[0]
    if (!order) {
      return res.status(404).json({ error: "Order not found" })
    }

    const addr = order.shipping_address || {}
    const meta = (order.metadata || {}) as Record<string, any>
    const fulfillments: any[] = Array.isArray(order.fulfillments) ? order.fulfillments : []
    const fStatus = String(order.fulfillment_status || "").toLowerCase()
    const isDelivered =
      String(meta.delhivery_status || meta.shiprocket_status || "").toLowerCase() === "delivered" ||
      fStatus === "delivered" ||
      fulfillments.some((f) => Boolean(f.delivered_at) && !f.canceled_at)

    if (isDelivered) {
      return res.status(400).json({
        error: "Order is already marked as Delivered. Cannot create a new Shiprocket AWB.",
      })
    }

    const isAlreadyShipped =
      fStatus === "shipped" ||
      fStatus === "partially_shipped" ||
      fStatus === "fulfilled" ||
      fulfillments.some((f) => Boolean(f.shipped_at) && !f.canceled_at)

    if (isAlreadyShipped && !force_remanifest) {
      return res.status(409).json({
        requires_confirmation: true,
        error: "This order is already marked as shipped/fulfilled. Confirm before creating another AWB.",
      })
    }

    const paymentSplitMode = meta.payment_split_mode as string | undefined
    const orderTotal = toNumber(order.total)
    const isCod = paymentSplitMode === "full_cod" || paymentSplitMode === "partial_50"
    const codAmount =
      paymentSplitMode === "partial_50"
        ? toNumber(meta.cod_balance_due ?? Math.floor(Math.round(orderTotal * 100) / 2) / 100)
        : paymentSplitMode === "full_cod"
        ? toNumber(meta.cod_balance_due ?? orderTotal)
        : 0

    const customerName =
      [addr.first_name, addr.last_name].filter(Boolean).join(" ").trim() ||
      order.email ||
      "Taj Petha Customer"
    const addressLine = [addr.address_1, addr.address_2].filter(Boolean).join(", ").trim()
    const productItems = (order.items || []).filter(
      (i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
    )
    const srItems = productItems.map((i: any, idx: number) => ({
      name: String(i.title || "Agra Petha"),
      sku: String(i.variant_sku || i.sku || `TAJ-${idx + 1}`),
      units: Math.max(1, Number(i.quantity) || 1),
      selling_price: Math.max(1, toNumber(i.unit_price)),
    }))

    const srRes = await createShiprocketShipment({
      orderId: order.id,
      orderDisplayId: order.display_id || order.id,
      orderDateIso: order.created_at,
      customerName,
      email: order.email || "orders@tajpetha.in",
      address: addressLine || "India",
      city: addr.city || "",
      state: addr.province || "",
      pin: addr.postal_code || "",
      phone: addr.phone || "",
      paymentMode: isCod ? "COD" : "Prepaid",
      codAmount,
      totalAmount: orderTotal,
      items: srItems,
      weightGrams: Number(weight_grams) || 500,
      lengthCm: Number(length_cm) || 20,
      breadthCm: Number(breadth_cm) || 15,
      heightCm: Number(height_cm) || 10,
      courierId: courier_id ? Number(courier_id) : undefined,
      pickupLocation: pickup_location,
    })

    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        shipping_provider: "shiprocket",
        shiprocket_order_id: srRes.sr_order_id,
        shiprocket_shipment_id: srRes.shipment_id,
        shiprocket_waybill: srRes.waybill,
        shiprocket_courier: srRes.courier_name,
        shiprocket_tracking_url: srRes.tracking_url,
        shiprocket_status: srRes.status,
        shiprocket_manifested_at: new Date().toISOString(),
        shiprocket_mock: srRes.mock,
      },
    })

    let fulfillmentId: string | null = null
    let fulfillmentError: string | null = null
    try {
      const stockLocationService = req.scope.resolve(Modules.STOCK_LOCATION) as any
      const locations = await stockLocationService.listStockLocations({}, { take: 1 })
      const locationId = locations?.[0]?.id
      const itemsToFulfill = productItems
        .filter((i: any) => i?.id && Number(i.quantity) > 0)
        .map((i: any) => ({ id: i.id, quantity: Number(i.quantity) }))

      if (itemsToFulfill.length > 0) {
        const { result: fulfillment } = await createOrderFulfillmentWorkflow(req.scope).run({
          input: { order_id: order.id, location_id: locationId, items: itemsToFulfill },
        })
        fulfillmentId = fulfillment?.id || null
        if (fulfillmentId) {
          await createOrderShipmentWorkflow(req.scope).run({
            input: {
              order_id: order.id,
              fulfillment_id: fulfillmentId,
              items: itemsToFulfill,
              labels: [{ tracking_number: srRes.waybill, tracking_url: srRes.tracking_url, label_url: srRes.tracking_url }],
            },
          })
          await orderService.updateOrders(order.id, {
            metadata: {
              ...meta,
              shipping_provider: "shiprocket",
              shiprocket_order_id: srRes.sr_order_id,
              shiprocket_shipment_id: srRes.shipment_id,
              shiprocket_waybill: srRes.waybill,
              shiprocket_courier: srRes.courier_name,
              shiprocket_tracking_url: srRes.tracking_url,
              shiprocket_status: srRes.status,
              shiprocket_manifested_at: new Date().toISOString(),
              shiprocket_mock: srRes.mock,
              delhivery_fulfillment_id: fulfillmentId,
            },
          })
        }
      }
    } catch (fulErr: any) {
      fulfillmentError = fulErr?.message || "Fulfillment step skipped"
    }

    await appendAuditLog(req.scope, {
      category: "shiprocket",
      action: `AWB Assigned (${srRes.courier_name})`,
      status: "success",
      order_id: order.id,
      waybill: srRes.waybill,
      detail: `Mode: ${isCod ? `COD ₹${codAmount}` : "Prepaid"}, Shipment ID: ${srRes.shipment_id}`,
    })

    return res.status(200).json({ ...srRes, fulfillment_id: fulfillmentId, fulfillment_error: fulfillmentError })
  } catch (err: any) {
    const status = err?.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500
    return res.status(status).json({ error: err.message || "Failed to create Shiprocket shipment" })
  }
}
