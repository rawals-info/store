import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import {
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
} from "@medusajs/core-flows"
import { createDelhiveryShipment } from "../../../../util/delhivery"
import { appendAuditLog } from "../../../../util/checkout-settings"

function toNumber(val: any): number {
  if (val == null) return 0
  if (typeof val === "number") return val
  if (typeof val === "string") return parseFloat(val) || 0
  if (typeof val?.toNumber === "function") return val.toNumber()
  if (val?.value !== undefined) return Number(val.value) || 0
  return Number(val) || 0
}

/**
 * GET /admin/delhivery/shipments
 * Lists recent orders with their payment mode, COD balance, and Delhivery AWB status.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const query = req.scope.resolve("query")
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "fulfillment_status",
        "email",
        "total",
        "created_at",
        "metadata",
        "shipping_address.*",
        "items.*",
      ],
      pagination: {
        take: 50,
        skip: 0,
        order: { created_at: "DESC" },
      },
    })

    return res.status(200).json({ orders: orders || [] })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to load orders" })
  }
}

/**
 * POST /admin/delhivery/shipments
 * Manifests an order on Delhivery, creates Medusa fulfillment + shipment with tracking, and updates order metadata.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const {
    order_id,
    weight_grams = 500,
    length_cm = 20,
    breadth_cm = 15,
    height_cm = 10,
    shipping_mode = "Express",
    warehouse_name,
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
      String(meta.delhivery_status || "").toLowerCase() === "delivered" ||
      fStatus === "delivered" ||
      fulfillments.some((f) => Boolean(f.delivered_at) && !f.canceled_at)

    if (isDelivered) {
      return res.status(400).json({
        error: "Order is already marked as Delivered. Cannot create a new Delhivery AWB.",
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

    // Determine Prepaid vs COD + exact cod_amount
    const paymentSplitMode = meta.payment_split_mode as string | undefined
    const orderTotal = toNumber(order.total)
    const isCod = paymentSplitMode === "full_cod" || paymentSplitMode === "partial_50"
    const codAmount =
      paymentSplitMode === "partial_50"
        ? toNumber(meta.cod_balance_due ?? Math.ceil(orderTotal / 2))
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
    const totalQty = productItems.reduce(
      (sum: number, item: any) => sum + (Number(item.quantity) || 1),
      0
    )
    const productsDesc = productItems
      .map((i: any) => `${i.title} x${i.quantity}`)
      .join(", ")

    const delhiveryRes = await createDelhiveryShipment({
      orderId: order.id,
      orderDisplayId: order.display_id || order.id,
      customerName,
      address: addressLine || "India",
      city: addr.city || "",
      state: addr.province || "",
      pin: addr.postal_code || "",
      phone: addr.phone || "",
      paymentMode: isCod ? "COD" : "Prepaid",
      codAmount,
      totalAmount: orderTotal,
      productsDesc: productsDesc || "Agra Petha & Sweets",
      quantity: totalQty || 1,
      weightGrams: Number(weight_grams) || 500,
      lengthCm: Number(length_cm) || 20,
      breadthCm: Number(breadth_cm) || 15,
      heightCm: Number(height_cm) || 10,
      shippingMode: shipping_mode === "Surface" ? "Surface" : "Express",
      warehouseName: warehouse_name,
    })

    // Save AWB & status in order metadata
    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        delhivery_waybill: delhiveryRes.waybill,
        delhivery_tracking_url: delhiveryRes.tracking_url,
        delhivery_status: delhiveryRes.status,
        delhivery_manifested_at: new Date().toISOString(),
        delhivery_mock: delhiveryRes.mock,
      },
    })

    // Create Medusa fulfillment + shipment with tracking number so shipped email triggers automatically
    let fulfillmentId: string | null = null
    let fulfillmentError: string | null = null
    try {
      const stockLocationService = req.scope.resolve(Modules.STOCK_LOCATION) as any
      const locations = await stockLocationService.listStockLocations({}, { take: 1 })
      const locationId = locations?.[0]?.id

      const itemsToFulfill = (order.items || [])
        .filter((i: any) => i?.id && Number(i.quantity) > 0 && !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
        .map((i: any) => ({ id: i.id, quantity: Number(i.quantity) }))

      if (itemsToFulfill.length > 0) {
        const { result: fulfillment } = await createOrderFulfillmentWorkflow(req.scope).run({
          input: {
            order_id: order.id,
            location_id: locationId,
            items: itemsToFulfill,
          },
        })

        fulfillmentId = fulfillment?.id || null

        if (fulfillmentId) {
          await orderService.updateOrders(order.id, {
            metadata: {
              ...meta,
              delhivery_waybill: delhiveryRes.waybill,
              delhivery_tracking_url: delhiveryRes.tracking_url,
              delhivery_status: delhiveryRes.status,
              delhivery_manifested_at: new Date().toISOString(),
              delhivery_mock: delhiveryRes.mock,
              delhivery_fulfillment_id: fulfillmentId,
            },
          })

          await createOrderShipmentWorkflow(req.scope).run({
            input: {
              order_id: order.id,
              fulfillment_id: fulfillmentId,
              items: itemsToFulfill,
              labels: [
                {
                  tracking_number: delhiveryRes.waybill,
                  tracking_url: delhiveryRes.tracking_url,
                  label_url: delhiveryRes.tracking_url,
                },
              ],
            },
          })
        }
      }
    } catch (fulfillErr: any) {
      fulfillmentError = fulfillErr?.message || String(fulfillErr)
      console.warn("[Delhivery] Medusa fulfillment step warning:", fulfillmentError)
    }

    await appendAuditLog(req.scope, {
      category: "delhivery",
      action: "AWB Manifested",
      status: fulfillmentError ? "warning" : "success",
      order_id: order.id,
      waybill: delhiveryRes.waybill,
      detail: `Order #${order.display_id} manifested (${isCod ? `COD ₹${codAmount}` : "Prepaid"})${fulfillmentError ? ` | Fulfillment note: ${fulfillmentError}` : ""}`,
    })

    return res.status(200).json({
      success: true,
      waybill: delhiveryRes.waybill,
      tracking_url: delhiveryRes.tracking_url,
      status: delhiveryRes.status,
      mock: delhiveryRes.mock,
      fulfillment_id: fulfillmentId,
      fulfillment_error: fulfillmentError,
    })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to manifest Delhivery shipment" })
  }
}
