import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import {
  buildButton,
  buildHeroStatusCard,
  buildInfoBox,
  buildLuxuryTemplate,
  buildOrderDetailsBox,
  buildParagraph,
  buildSignOff,
  sendLuxuryEmail,
} from "./email"

export function getStorefrontBaseUrl(): string {
  const raw =
    process.env.STOREFRONT_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    "https://tajpetha.in"
  return raw.replace(/\/+$/, "")
}

export function buildTrackOrderUrl(contact?: string): string {
  const base = `${getStorefrontBaseUrl()}/track-order`
  if (!contact) return base
  return `${base}?contact=${encodeURIComponent(contact.trim())}`
}

export function isOutForDeliveryStatus(status: string): boolean {
  const s = String(status || "").toLowerCase().trim()
  return (
    s.includes("out for delivery") ||
    s === "ofd" ||
    s.includes("out_for_delivery")
  )
}

/**
 * Sends a one-time "Out for Delivery" Brevo email when a courier webhook
 * reports OFD, deduplicated via `order.metadata.ofd_email_sent`.
 */
export async function sendOutForDeliveryEmail(
  container: any,
  orderId: string,
  info: {
    courierName: string
    waybill: string
    trackingUrl?: string
    location?: string
  }
): Promise<boolean> {
  try {
    const orderService = container.resolve(Modules.ORDER) as IOrderModuleService
    const order: any = await orderService.retrieveOrder(orderId, {
      select: ["id", "display_id", "email", "total", "currency_code", "metadata", "no_notification"],
      relations: ["shipping_address"],
    })

    if (!order || order.no_notification === true || !order.email) return false
    const meta = (order.metadata || {}) as Record<string, any>
    if (meta.ofd_email_sent) return false

    const displayId = order.display_id ? `${order.display_id}` : order.id
    const customerName =
      order.shipping_address?.first_name ||
      order.email.split("@")[0] ||
      "Valued Customer"
    const codDue = Number(meta.cod_balance_due || 0)
    const trackPageUrl = buildTrackOrderUrl(order.email)
    const directUrl = info.trackingUrl || trackPageUrl

    const detailsRows = `
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-size:13px;color:#334155;">
        <tr>
          <td style="padding:4px 0;color:#64748B;">Order Number</td>
          <td align="right" style="padding:4px 0;font-weight:700;color:#0F172A;font-family:monospace;">#${displayId}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#64748B;">Courier Partner</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#0F172A;">${info.courierName}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#64748B;">AWB / Tracking #</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#0F172A;font-family:monospace;">${info.waybill}</td>
        </tr>
        ${
          info.location
            ? `<tr><td style="padding:4px 0;color:#64748B;">Current Hub</td><td align="right" style="padding:4px 0;font-weight:600;color:#0F172A;">${info.location}</td></tr>`
            : ""
        }
      </table>
    `

    const codBox =
      codDue > 0
        ? buildInfoBox(
            "Cash on Delivery Reminder",
            `Please keep <strong>&#8377;${Math.round(codDue).toLocaleString("en-IN")}</strong> ready in cash or UPI for the delivery executive.`,
            "amber"
          )
        : ""

    const body = `
      ${buildHeroStatusCard({
        icon: "🚚",
        badgeText: "Out for Delivery Today",
        orderId: displayId,
        title: `Hi ${customerName}, your Taj Petha order is arriving today!`,
        subtitle: `Our delivery partner (${info.courierName}) is out with your parcel and will reach your doorstep soon.`,
      })}
      ${buildParagraph("Please ensure someone is available at the delivery address to receive your fresh Agra Petha parcel.")}
      ${buildOrderDetailsBox(detailsRows)}
      ${codBox}
      ${buildButton(directUrl, "Track Live Delivery")}
      <div style="text-align:center;margin-top:8px;">
        <a href="${trackPageUrl}" style="font-size:12px;color:#B45309;font-weight:600;text-decoration:none;">View full status on tajpetha.in &rarr;</a>
      </div>
      ${buildSignOff()}
    `

    const html = buildLuxuryTemplate(
      `Order #${displayId} Out for Delivery`,
      body,
      `Arriving today via ${info.courierName}`
    )

    await sendLuxuryEmail({
      to: order.email,
      name: customerName,
      subject: `Out for Delivery Today: Taj Petha Order #${displayId}`,
      html,
    })

    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        ofd_email_sent: true,
        ofd_email_sent_at: new Date().toISOString(),
      },
    })

    return true
  } catch (err) {
    console.warn("[OFD Email] Failed:", err)
    return false
  }
}
