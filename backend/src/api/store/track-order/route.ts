import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { trackDelhiveryShipment } from "../../../util/delhivery"
import { trackShiprocketShipment } from "../../../util/shiprocket"
import { computePrepaidConversionOffer } from "../../../util/cod-prepaid"

const SYNC_TTL_MS = 15 * 60 * 1000 // 15 minutes

function normalizePhone10(val: string): string {
  const digits = val.replace(/\D/g, "")
  return digits.length >= 10 ? digits.slice(-10) : ""
}

function formatFallbackEdd(createdAt: string | Date): string {
  const start = new Date(createdAt)
  const min = new Date(start.getTime() + 3 * 86400_000)
  const max = new Date(start.getTime() + 6 * 86400_000)
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })
  return `${fmt(min)} – ${fmt(max)}`
}

function computeMilestone(params: {
  orderStatus: string
  fulfillmentStatus: string
  waybill: string
  courierStatus: string
}): { step: number; label: string } {
  const os = params.orderStatus.toLowerCase()
  const fs = params.fulfillmentStatus.toLowerCase()
  const cs = params.courierStatus.toLowerCase()

  if (os === "canceled") return { step: 0, label: "Canceled" }
  if (fs === "delivered" || cs === "delivered") return { step: 5, label: "Delivered" }
  if (cs.includes("out for delivery") || cs === "ofd" || cs.includes("out_for_delivery")) {
    return { step: 4, label: "Out for Delivery" }
  }
  if (
    cs.includes("transit") ||
    cs.includes("dispatched") ||
    cs.includes("reached") ||
    cs.includes("picked") ||
    fs === "shipped" ||
    fs === "partially_shipped"
  ) {
    return { step: 3, label: "In Transit" }
  }
  if (params.waybill || fs === "fulfilled") {
    return { step: 2, label: "Packed & AWB Booked" }
  }
  return { step: 1, label: "Order Confirmed" }
}

/**
 * GET /store/track-order?contact=<email_or_phone>
 * Public order tracking lookup by customer email or 10-digit phone number (no order # required).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const rawContact = String(req.query?.contact || "").trim()
  if (!rawContact) {
    return res.status(400).json({ error: "Please enter your email address or 10-digit phone number." })
  }

  const isEmail = rawContact.includes("@")
  const phone10 = isEmail ? "" : normalizePhone10(rawContact)

  if (!isEmail && !phone10) {
    return res.status(400).json({
      error: "Enter a valid email address or 10-digit mobile number.",
    })
  }

  try {
    const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
    const matchRes = await pg.raw(
      `SELECT o.id
       FROM "order" o
       LEFT JOIN order_address oa ON oa.id = o.shipping_address_id
       WHERE o.deleted_at IS NULL
         AND (
           (? = true AND LOWER(o.email) = LOWER(?))
           OR (? = false AND RIGHT(REGEXP_REPLACE(COALESCE(oa.phone, ''), '[^0-9]', '', 'g'), 10) = ?)
         )
       ORDER BY o.created_at DESC
       LIMIT 10`,
      [isEmail, rawContact, isEmail, phone10]
    )

    const orderIds: string[] = (matchRes?.rows || []).map((r: any) => r.id).filter(Boolean)
    if (orderIds.length === 0) {
      return res.status(200).json({ orders: [] })
    }

    const query = req.scope.resolve("query")
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)

    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "fulfillment_status",
        "currency_code",
        "total",
        "subtotal",
        "item_total",
        "shipping_total",
        "discount_total",
        "summary",
        "created_at",
        "metadata",
        "payment_collections.amount",
        "shipping_address.city",
        "shipping_address.province",
        "shipping_address.postal_code",
        "items.id",
        "items.title",
        "items.variant_title",
        "items.quantity",
        "items.detail.quantity",
        "items.unit_price",
        "items.thumbnail",
        "items.adjustments.code",
        "items.adjustments.amount",
        "shipping_methods.name",
        "shipping_methods.amount",
        "shipping_methods.data",
        "items.metadata",
        "fulfillments.id",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.canceled_at",
        "fulfillments.labels.tracking_number",
        "fulfillments.labels.tracking_url",
      ],
      filters: { id: orderIds },
      pagination: { take: 10 },
    })

    const sorted = (orders || []).sort(
      (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )

    const results = await Promise.all(
      sorted.map(async (order: any) => {
        const meta = (order.metadata || {}) as Record<string, any>
        const activeFulfillment = (order.fulfillments || []).find((f: any) => !f.canceled_at)
        const label = activeFulfillment?.labels?.[0]

        const isShiprocket = meta.shipping_provider === "shiprocket" || Boolean(meta.shiprocket_waybill)
        const isDelhivery = !isShiprocket && Boolean(meta.delhivery_waybill)
        const waybill = String(
          (isShiprocket ? meta.shiprocket_waybill : meta.delhivery_waybill) ||
            meta.shiprocket_waybill ||
            meta.delhivery_waybill ||
            label?.tracking_number ||
            ""
        )
        let trackingUrl = String(
          (isShiprocket ? meta.shiprocket_tracking_url : meta.delhivery_tracking_url) ||
            meta.shiprocket_tracking_url ||
            meta.delhivery_tracking_url ||
            label?.tracking_url ||
            ""
        )
        if (!trackingUrl && waybill) {
          trackingUrl = waybill.startsWith("http")
            ? waybill
            : `https://www.aftership.com/track?t=${encodeURIComponent(waybill)}`
        }
        const detectManualCourier = (urlStr: string): string => {
          const u = urlStr.toLowerCase()
          if (u.includes("dtdc")) return "DTDC Express"
          if (u.includes("bluedart")) return "BlueDart Express"
          if (u.includes("indiapost")) return "India Post"
          if (u.includes("xpressbees")) return "Xpressbees"
          if (u.includes("ecom")) return "Ecom Express"
          if (u.includes("shadowfax")) return "Shadowfax"
          return "Express Courier"
        }
        let statusText = String(
          (isShiprocket ? meta.shiprocket_status : meta.delhivery_status) ||
            meta.shiprocket_status ||
            meta.delhivery_status ||
            ""
        )
        let lastLocation = String(
          (isShiprocket ? meta.shiprocket_last_location : meta.delhivery_last_location) ||
            meta.shiprocket_last_location ||
            meta.delhivery_last_location ||
            ""
        )
        let estimatedDelivery: string | null = meta.estimated_delivery || null
        let scans: any[] = Array.isArray(meta.tracking_scans) ? meta.tracking_scans : []
        const lastSyncIso = isShiprocket ? meta.shiprocket_last_sync : meta.delhivery_last_sync
        const isTerminal =
          order.status === "canceled" ||
          String(order.fulfillment_status).toLowerCase() === "delivered" ||
          statusText.toLowerCase() === "delivered"

        const stale =
          !lastSyncIso || Date.now() - new Date(lastSyncIso).getTime() > SYNC_TTL_MS

        if (waybill && (isShiprocket || isDelhivery) && !isTerminal && stale) {
          try {
            const live: any = isShiprocket
              ? await trackShiprocketShipment(waybill)
              : await trackDelhiveryShipment(waybill)

            if (live && !live.mock) {
              statusText = live.status || statusText
              lastLocation = live.status_location || lastLocation
              if (live.expected_delivery_date) {
                estimatedDelivery = String(live.expected_delivery_date)
              }
              if (Array.isArray(live.scans) && live.scans.length > 0) {
                scans = live.scans.slice(0, 6)
              }
              const patch = isShiprocket
                ? {
                    shiprocket_status: statusText,
                    shiprocket_last_location: lastLocation,
                    shiprocket_last_sync: new Date().toISOString(),
                  }
                : {
                    delhivery_status: statusText,
                    delhivery_last_location: lastLocation,
                    delhivery_last_sync: new Date().toISOString(),
                  }
              await orderService.updateOrders(order.id, {
                metadata: {
                  ...meta,
                  ...patch,
                  estimated_delivery: estimatedDelivery,
                  tracking_scans: scans,
                },
              })
            }
          } catch {
            // Keep cached metadata if live courier API times out
          }
        }

        const milestone = computeMilestone({
          orderStatus: String(order.status || ""),
          fulfillmentStatus: String(order.fulfillment_status || ""),
          waybill,
          courierStatus: statusText,
        })

        const productItems = (order.items || [])
          .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
          .map((i: any) => ({
            id: i.id,
            title: i.title,
            variant_title: i.variant_title,
            quantity: Number(i.quantity ?? i.detail?.quantity ?? 1) || 1,
            unit_price: Number(i.unit_price || 0),
            thumbnail: i.thumbnail,
          }))

        const rawSummaryTotal = Number(order?.summary?.current_order_total ?? 0)
        const rawPaymentTotal = Number(order?.payment_collections?.[0]?.amount ?? 0)
        const rawOrderTotal = Number(order.total || 0)
        let resolvedTotal = Math.max(rawSummaryTotal, rawPaymentTotal, rawOrderTotal)
        if (meta.converted_to_prepaid_at && Number(meta.online_paid_now || 0) > 0) {
          resolvedTotal = Number(meta.online_paid_now)
        }

        const itemsSubtotal = productItems.reduce(
          (sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1),
          0
        )
        const codFeeAmount = meta.converted_to_prepaid_at
          ? 0
          : Math.max(0, Number(meta.cod_fee || 0))
        const systemFeeSmTotal = (order.shipping_methods || [])
          .filter((sm: any) => ["cod_fee", "transit_protection"].includes(sm?.data?.type))
          .reduce((sum: number, sm: any) => sum + Number(sm.amount || 0), 0)
        const shippingTotal = Math.max(
          0,
          Number(order.shipping_total || 0) - (systemFeeSmTotal || codFeeAmount)
        )
        const shippingMethodsList = (order.shipping_methods || []).filter(
          (sm: any) => !["cod_fee", "transit_protection"].includes(sm?.data?.type)
        )
        const shippingLabel =
          shippingMethodsList[0]?.name || "Standard Shipping"

        const discountMap = new Map<string, number>()
        for (const it of order.items || []) {
          if (["cod_fee", "transit_protection"].includes(it?.metadata?.type)) continue
          for (const adj of it.adjustments || []) {
            const code = String(adj.code || "DISCOUNT")
            discountMap.set(code, (discountMap.get(code) || 0) + Number(adj.amount || 0))
          }
        }
        const discounts: { code: string; amount: number }[] = []
        for (const [code, amt] of discountMap.entries()) {
          const rounded = Math.round(amt)
          if (rounded > 0) discounts.push({ code, amount: rounded })
        }
        const discountTotal = Math.max(
          0,
          Math.round(itemsSubtotal + shippingTotal + codFeeAmount - resolvedTotal)
        )
        if (discounts.length === 0 && discountTotal > 0) {
          discounts.push({ code: "PROMO", amount: discountTotal })
        }

        const prepaidOffer = await computePrepaidConversionOffer(
          req.scope,
          { ...order, items: productItems },
          milestone.step
        )

        return {
          id: order.id,
          display_id: order.display_id,
          created_at: order.created_at,
          status: order.status,
          fulfillment_status: order.fulfillment_status,
          milestone,
          destination: [
            order.shipping_address?.city,
            order.shipping_address?.province,
            order.shipping_address?.postal_code,
          ]
            .filter(Boolean)
            .join(", "),
          payment_mode: meta.payment_split_mode || meta.payment_mode || "prepaid",
          cod_balance_due: Number(meta.cod_balance_due || 0),
          total: resolvedTotal,
          pricing: {
            subtotal: Math.round(itemsSubtotal),
            shipping_label: shippingLabel,
            shipping_total: Math.round(shippingTotal),
            cod_fee: Math.round(codFeeAmount),
            discount_total: discountTotal,
            discounts,
            total: Math.round(resolvedTotal),
            online_paid: meta.converted_to_prepaid_at
              ? Math.round(resolvedTotal)
              : Math.max(0, Math.round(resolvedTotal - Number(meta.cod_balance_due || 0))),
            cod_due: Math.round(Number(meta.cod_balance_due || 0)),
          },
          prepaid_offer: prepaidOffer,
          converted_to_prepaid: Boolean(meta.converted_to_prepaid_at),
          currency_code: order.currency_code || "inr",
          items: productItems,
          tracking: {
            provider: isShiprocket
              ? "Shiprocket"
              : isDelhivery
              ? "Delhivery"
              : waybill
              ? detectManualCourier(trackingUrl)
              : null,
            courier_name:
              meta.shiprocket_courier ||
              (isShiprocket
                ? "Shiprocket Express"
                : isDelhivery
                ? "Delhivery Air"
                : waybill
                ? detectManualCourier(trackingUrl)
                : null),
            waybill: waybill || null,
            tracking_url: trackingUrl || null,
            status_text: statusText || milestone.label,
            last_location: lastLocation || null,
            estimated_delivery: estimatedDelivery,
            estimated_delivery_fallback:
              milestone.step < 5 && milestone.step > 0
                ? formatFallbackEdd(order.created_at)
                : null,
            scans: scans.slice(0, 6),
          },
        }
      })
    )

    return res.status(200).json({ orders: results })
  } catch (err: any) {
    console.error("[track-order] Error:", err)
    return res.status(500).json({ error: "Unable to look up orders right now. Please try again." })
  }
}
