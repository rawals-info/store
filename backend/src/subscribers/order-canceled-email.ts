// @ts-ignore
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { sendLuxuryEmail, buildLuxuryTemplate, STATUS_EMAIL_BCC } from "../util/email"
import { resolveCancelPaymentSummary } from "../util/refund-helpers"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"

export default async function orderCanceledEmail({
  event,
  container,
}: SubscriberArgs<{ id?: string; order_id?: string; no_notification?: boolean; [key: string]: any }>) {
  if (event.data?.no_notification === true || event.data?.notify === false) {
    console.log(`[CanceledEmail] Skipping canceled email: admin disabled notification`)
    return
  }

  const orderId = event.data?.id || event.data?.order_id
  if (!orderId) {
    console.warn(`[CanceledEmail] No order ID provided in event data:`, event.data)
    return
  }

  console.log(`[CanceledEmail] Processing order cancellation email for:`, orderId)

  let order: any = null
  const query = container.resolve("query") as any

  // 1. Try to query full order graph including payment collections and summary
  if (query) {
    try {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: [
          "id",
          "display_id",
          "email",
          "total",
          "subtotal",
          "shipping_total",
          "tax_total",
          "discount_total",
          "currency_code",
          "created_at",
          "metadata",
          "shipping_address.*",
          "items.*",
          "payment_collections.*",
          "payment_collections.payments.*",
          "payment_collections.payments.refunds.*",
          "summary.*",
        ],
        filters: {
          id: orderId,
        },
      })

      if (orders && orders.length > 0) {
        order = orders[0]
      }
    } catch (qErr) {
      console.warn(`[CanceledEmail] Could not query order via graph:`, qErr)
    }
  }

  // 2. Fallback to order service if graph failed
  if (!order) {
    try {
      const orderService = container.resolve<IOrderModuleService>(Modules.ORDER)
      order = await orderService.retrieveOrder(orderId, {
        select: ["id", "display_id", "email", "total", "currency_code", "created_at", "metadata"],
        relations: ["shipping_address", "items", "payment_collections", "payment_collections.payments"],
      })
    } catch (orderErr) {
      console.error(`[CanceledEmail] Could not retrieve order by ID:`, orderErr)
      return
    }
  }

  if (!order) {
    console.error(`[CanceledEmail] Order not found: ${orderId}`)
    return
  }

  if (order.no_notification === true) {
    console.log(`[CanceledEmail] Skipping canceled email: order ${order.id} has no_notification = true`)
    return
  }

  const customerName =
    order.shipping_address?.first_name ||
    order.email?.split("@")[0] ||
    "Valued Customer"
  const displayId = order.display_id ? `${order.display_id}` : order.id
  const currency = order.currency_code?.toUpperCase?.() || "INR"

  const fmt = (amt: number) =>
    Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency,
      maximumFractionDigits: 2,
    }).format(amt)

  // Calculate payment state
  const asNumber = (val: any): number => {
    if (val == null) return 0
    if (typeof val === "number") return val
    if (typeof val === "string") return parseFloat(val)
    if (typeof val.toNumber === "function") return val.toNumber()
    if (typeof val.value !== "undefined") return Number(val.value)
    return Number(val)
  }

  const orderTotal = asNumber(order.total)
  
  // Calculate ONLY actually captured online payments & actual refunds (never count COD "authorized" or taj-cod)
  let capturedTotal = 0
  let medusaRefundedTotal = 0
  if (order.payment_collections && Array.isArray(order.payment_collections)) {
    for (const pCol of order.payment_collections) {
      if (pCol.payments && Array.isArray(pCol.payments)) {
        for (const p of pCol.payments) {
          const isCodProvider = String(p.provider_id || "").includes("taj-cod")
          if (!isCodProvider && p.status === "captured") {
            capturedTotal += asNumber(p.amount)
            if (Array.isArray(p.refunds)) {
              for (const r of p.refunds) {
                medusaRefundedTotal += asNumber(r?.amount)
              }
            }
          }
        }
      }
    }
  }
  const meta = (order.metadata || {}) as Record<string, any>
  if (capturedTotal === 0 && meta.converted_to_prepaid_at && Number(meta.online_paid_now || 0) > 0) {
    capturedTotal = asNumber(meta.online_paid_now)
  }
  if (capturedTotal === 0 && meta.payment_split_mode !== "full_cod" && order.summary?.paid_total != null) {
    capturedTotal = asNumber(order.summary.paid_total)
  }

  const isPartialCod = meta.payment_split_mode === "partial_cod" && !meta.converted_to_prepaid_at
  const cancelSummary = resolveCancelPaymentSummary({
    capturedTotal,
    medusaRefundedTotal,
    manualRefundTotalInr: meta.manual_refund_total_inr,
    orderTotal,
    isPartialCod,
  })

  // Determine Payment & Refund Case (chargeback-safe: never promise full refund when partial or unreviewed)
  let paymentCardHtml = ""
  if (cancelSummary.kind === "full_refunded") {
    paymentCardHtml = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ECFDF5; border: 1.5px solid #A7F3D0; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 18px 20px;">
            <div style="display: inline-block; background-color: #059669; color: #FFFFFF; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 3px 10px; border-radius: 9999px; margin-bottom: 8px;">
              Full Refund Processed
            </div>
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 800; color: #065F46; margin-bottom: 6px;">
              ${fmt(cancelSummary.refundedAmount)} has been refunded to your account
            </div>
            <div style="font-size: 13px; color: #047857; line-height: 1.6;">
              Your full refund of <strong>${fmt(cancelSummary.refundedAmount)}</strong> has been processed back to your original payment source (UPI / Card / NetBanking). Depending on your bank&apos;s settlement schedule, funds will reflect within <strong>3–5 business days</strong>.
            </div>
          </td>
        </tr>
      </table>
    `
  } else if (cancelSummary.kind === "partial_refunded") {
    paymentCardHtml = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #FFFBEB; border: 1.5px solid #FDE68A; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 18px 20px;">
            <div style="display: inline-block; background-color: #D97706; color: #FFFFFF; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 3px 10px; border-radius: 9999px; margin-bottom: 8px;">
              Partial Refund Processed
            </div>
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 800; color: #92400E; margin-bottom: 6px;">
              ${fmt(cancelSummary.refundedAmount)} has been refunded to your account
            </div>
            <div style="font-size: 13px; color: #B45309; line-height: 1.6;">
              A partial refund of <strong>${fmt(cancelSummary.refundedAmount)}</strong> (out of <strong>${fmt(cancelSummary.capturedAmount)}</strong> paid online) has been processed back to your original payment method as per our cancellation &amp; perishable goods policy. Funds will reflect within <strong>3–5 business days</strong>.${cancelSummary.unpaidBalance > 0 && isPartialCod ? ` The unpaid balance of <strong>${fmt(cancelSummary.unpaidBalance)}</strong> has been cancelled.` : ""}
            </div>
          </td>
        </tr>
      </table>
    `
  } else if (cancelSummary.kind === "partial_cod_pending_review") {
    paymentCardHtml = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #FFFBEB; border: 1.5px solid #FDE68A; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 18px 20px;">
            <div style="display: inline-block; background-color: #D97706; color: #FFFFFF; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 3px 10px; border-radius: 9999px; margin-bottom: 8px;">
              Cancellation Recorded &bull; Policy Review
            </div>
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 800; color: #92400E; margin-bottom: 6px;">
              Paid Advance: ${fmt(cancelSummary.capturedAmount)}
            </div>
            <div style="font-size: 13px; color: #B45309; line-height: 1.6;">
              Your order has been cancelled and the unpaid COD balance of <strong>${fmt(cancelSummary.unpaidBalance)}</strong> has been cancelled. Any eligible refund on your paid advance of <strong>${fmt(cancelSummary.capturedAmount)}</strong> under our cancellation &amp; perishable goods policy will be processed within <strong>3–5 business days</strong>.
            </div>
          </td>
        </tr>
      </table>
    `
  } else if (cancelSummary.kind === "prepaid_pending_review") {
    paymentCardHtml = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #FFFBEB; border: 1.5px solid #FDE68A; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 18px 20px;">
            <div style="display: inline-block; background-color: #D97706; color: #FFFFFF; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 3px 10px; border-radius: 9999px; margin-bottom: 8px;">
              Cancellation Recorded &bull; Refund Review
            </div>
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 800; color: #92400E; margin-bottom: 6px;">
              Order Cancelled &bull; Paid Online: ${fmt(cancelSummary.capturedAmount)}
            </div>
            <div style="font-size: 13px; color: #B45309; line-height: 1.6;">
              Your cancellation has been recorded. Any eligible refund under our cancellation &amp; perishable goods policy will be processed back to your original payment source (UPI / Card / NetBanking) within <strong>3–5 business days</strong>.
            </div>
          </td>
        </tr>
      </table>
    `
  } else {
    // CASE: UNPAID / COD
    paymentCardHtml = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; border: 1.5px solid #E2E8F0; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 18px 20px;">
            <div style="display: inline-block; background-color: #475569; color: #FFFFFF; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 3px 10px; border-radius: 9999px; margin-bottom: 8px;">
              Cash on Delivery Cancelled
            </div>
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 800; color: #0F172A; margin-bottom: 6px;">
              No Payment Was Charged (&#8377;0.00)
            </div>
            <div style="font-size: 13px; color: #64748B; line-height: 1.6;">
              Since this was a Cash on Delivery order, no amount was charged online. Your order has been cancelled and no payment will be collected.
            </div>
          </td>
        </tr>
      </table>
    `
  }

  // Items table
  const items: any[] = Array.isArray(order.items) ? order.items : []
  const itemsHtml = items
    .map((it: any, index: number) => {
      const variantInfo = it.variant_title || it.variant_sku || ""
      const variantDisplay =
        variantInfo && variantInfo !== "Default variant" && variantInfo !== it.title
          ? `<div style="font-size: 12px; color: #64748B; margin-top: 2px;">Pack: ${variantInfo}</div>`
          : ""
      const isLast = index === items.length - 1

      return `
        <tr>
          <td style="padding: 14px 16px; ${isLast ? "" : "border-bottom: 1px solid #F1F5F9;"}">
            <div style="font-size: 13.5px; font-weight: 700; color: #0F172A;">${it.title}</div>
            ${variantDisplay}
            <div style="font-size: 12px; color: #94A3B8; margin-top: 3px;">Qty: ${it.quantity} &bull; ${fmt(asNumber(it.unit_price) * it.quantity)}</div>
          </td>
        </tr>
      `
    })
    .join("")

  const body = `
    <!-- Cancellation Status Banner -->
    <div style="text-align: center; margin-bottom: 26px;">
      <div style="display: inline-block; background-color: #FEF2F2; color: #991B1B; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 4px 14px; border-radius: 9999px; margin-bottom: 12px; border: 1px solid #FECACA;">
        Order Cancelled &bull; #${displayId}
      </div>
      <h1 style="margin: 0 0 8px 0; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 30px; font-weight: 700; color: #0F172A; line-height: 1.2;">
        Your Order Has Been Cancelled
      </h1>
      <p style="margin: 0 auto; font-size: 14px; color: #64748B; line-height: 1.6; max-width: 480px;">
        Hello ${customerName}, your Taj Petha order <strong>#${displayId}</strong> has been cancelled as requested.
      </p>
    </div>

    <!-- Dynamic Payment & Refund Status Card -->
    ${paymentCardHtml}

    <!-- Cancelled Items Summary -->
    ${
      items.length > 0
        ? `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 10px; margin-bottom: 24px; overflow: hidden;">
        <tr>
          <td style="background-color: #F8FAFC; padding: 12px 16px; border-bottom: 1px solid #E2E8F0;">
            <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #475569;">
              Cancelled Items
            </span>
          </td>
        </tr>
        ${itemsHtml}
      </table>
    `
        : ""
    }

    <!-- Support Concierge Card -->
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; margin-bottom: 8px;">
      <tr>
        <td style="padding: 20px; text-align: center;">
          <div style="font-size: 14px; font-weight: 700; color: #0F172A; margin-bottom: 6px;">
            Was this a mistake or do you need assistance?
          </div>
          <div style="font-size: 12.5px; color: #64748B; line-height: 1.5; margin-bottom: 14px; max-width: 440px; margin-left: auto; margin-right: auto;">
            ${
              capturedTotal > 0
                ? "If you cancelled by mistake or have any questions regarding your refund status, our Agra customer desk is ready to help."
                : "If you cancelled by mistake or would like to place a fresh order, our Agra customer desk is ready to help."
            }
          </div>
          <a href="https://wa.me/919259418994?text=Hello%20Taj%20Petha,%20I%20have%20an%20inquiry%20regarding%20my%20cancelled%20order%20%23${displayId}:" target="_blank" style="display: inline-block; background-color: #059669; color: #FFFFFF !important; font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 700; padding: 10px 24px; border-radius: 6px; text-decoration: none;">
            WhatsApp Customer Desk (+91 92594 18994)
          </a>
        </td>
      </tr>
    </table>
  `

  await sendLuxuryEmail({
    to: order.email as string,
    name: customerName,
    subject: `Your Taj Petha Order #${displayId} Has Been Cancelled`,
    html: buildLuxuryTemplate("Order Cancelled", body),
    bcc: STATUS_EMAIL_BCC,
  })

  console.log(`[CanceledEmail] Cancellation email successfully sent to ${order.email}`)
}

export const config: SubscriberConfig = {
  event: "order.canceled",
  context: { subscriberId: "order-canceled-email" },
}
