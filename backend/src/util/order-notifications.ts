import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { appendAuditLog, getCheckoutSettings } from "./checkout-settings"
import { shouldSendWhatsAppNotification } from "./whatsapp-prefs"
import { createRedisQueueBackend } from "./redis-kv"
import {
  buildOutForDeliveryWhatsAppMessage,
  getWhatsAppConfig,
} from "./whatsapp"
import { enqueueWhatsAppNotification } from "./whatsapp-queue"
import {
  buildButton,
  buildHeroStatusCard,
  buildInfoBox,
  buildLuxuryTemplate,
  buildOrderDetailsBox,
  buildParagraph,
  buildSignOff,
  sendLuxuryEmail,
  STATUS_EMAIL_BCC,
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
      bcc: STATUS_EMAIL_BCC,
    })

    await orderService.updateOrders(order.id, {
      metadata: {
        ...meta,
        ofd_email_sent: true,
        ofd_email_sent_at: new Date().toISOString(),
      },
    })

    if (order.shipping_address?.phone) {
      await enqueueOrderWhatsAppMessage(container, {
        orderId: order.id,
        phone: order.shipping_address.phone,
        type: "out_for_delivery",
        text: buildOutForDeliveryWhatsAppMessage({
          customerName,
          displayId,
          courierName: info.courierName,
          codDue,
          trackingUrl: directUrl,
        }),
      })
    }

    return true
  } catch (err) {
    console.warn("[OFD Email] Failed:", err)
    return false
  }
}

/**
 * Sends customer confirmation email + admin email/Slack alert when a COD order
 * is converted to Prepaid online before dispatch.
 */
export async function sendPrepaidConvertedNotifications(
  container: any,
  order: any,
  info: {
    paidAmount: number
    totalSavings: number
    razorpayPaymentId: string
  }
): Promise<void> {
  const displayId = order.display_id ? `${order.display_id}` : order.id
  const customerName =
    order.shipping_address?.first_name ||
    order.email?.split("@")[0] ||
    "Valued Customer"
  const trackPageUrl = buildTrackOrderUrl(order.email || "")

  // 1. Customer confirmation email
  if (order.email && order.no_notification !== true) {
    try {
      const detailsRows = `
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-size:13px;color:#334155;">
          <tr>
            <td style="padding:4px 0;color:#64748B;">Order Number</td>
            <td align="right" style="padding:4px 0;font-weight:700;color:#0F172A;font-family:monospace;">#${displayId}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;color:#64748B;">Paid Online Now</td>
            <td align="right" style="padding:4px 0;font-weight:700;color:#059669;font-family:monospace;">&#8377;${Math.round(info.paidAmount).toLocaleString("en-IN")}</td>
          </tr>
          ${
            info.totalSavings > 0
              ? `<tr><td style="padding:4px 0;color:#64748B;">Total Savings</td><td align="right" style="padding:4px 0;font-weight:700;color:#059669;font-family:monospace;">&#8377;${Math.round(info.totalSavings).toLocaleString("en-IN")}</td></tr>`
              : ""
          }
          <tr>
            <td style="padding:4px 0;color:#64748B;">Balance Due on Delivery</td>
            <td align="right" style="padding:4px 0;font-weight:700;color:#0F172A;font-family:monospace;">&#8377;0 (Prepaid)</td>
          </tr>
          <tr>
            <td style="padding:4px 0;color:#64748B;">Razorpay Reference</td>
            <td align="right" style="padding:4px 0;font-family:monospace;color:#475569;">${info.razorpayPaymentId}</td>
          </tr>
        </table>
      `
      const body = `
        ${buildHeroStatusCard({
          icon: "✅",
          badgeText: "Payment Confirmed · Prepaid",
          orderId: displayId,
          title: `Thank you, ${customerName}! Your order is now 100% Prepaid.`,
          subtitle: `We received your online payment of ₹${Math.round(info.paidAmount).toLocaleString("en-IN")}. Nothing is due on delivery.`,
        })}
        ${buildParagraph("Your order has been marked for priority dispatch from our Agra kitchen. You will receive your tracking link as soon as the courier picks up your box.")}
        ${buildOrderDetailsBox(detailsRows)}
        ${buildButton(trackPageUrl, "Track Your Order")}
        ${buildSignOff()}
      `
      await sendLuxuryEmail({
        to: order.email,
        name: customerName,
        subject: `Payment Confirmed: Taj Petha Order #${displayId} is Now Prepaid`,
        html: buildLuxuryTemplate(`Order #${displayId} Paid Online`, body, "₹0 Due on Delivery"),
      })
    } catch (err) {
      console.warn("[PrepaidConverted] Customer email failed:", err)
    }
  }

  // 2. Admin email notification
  const adminEmail = process.env.ADMIN_EMAIL
  if (adminEmail) {
    try {
      const body = `
        ${buildHeroStatusCard({
          icon: "💳",
          badgeText: "COD Converted to Prepaid",
          orderId: displayId,
          title: `Order #${displayId} was paid online before dispatch`,
          subtitle: `Customer ${customerName} (${order.email || "N/A"}) paid ₹${Math.round(info.paidAmount)} via Razorpay (${info.razorpayPaymentId}).`,
        })}
        ${buildParagraph("Ship this order as <strong>PREPAID (₹0 COD)</strong>. Admin Shipping & Payment widget has been updated automatically.")}
      `
      await sendLuxuryEmail({
        to: adminEmail,
        name: "Taj Petha Admin",
        subject: `[Admin] Order #${displayId} Converted COD → Prepaid (₹${Math.round(info.paidAmount)} Paid)`,
        html: buildLuxuryTemplate(`COD → Prepaid: #${displayId}`, body, "Ship as Prepaid (₹0 COD)"),
      })
    } catch (err) {
      console.warn("[PrepaidConverted] Admin email failed:", err)
    }
  }

  // 3. Slack notification (if configured)
  try {
    const notificationService = container.resolve(Modules.NOTIFICATION) as any
    await notificationService.createNotifications({
      to: "slack",
      channel: "slack",
      template: "order-prepaid-converted",
      data: {
        message: `💳 Order #${displayId} converted COD → Prepaid! ₹${Math.round(info.paidAmount)} paid online (Saved ₹${Math.round(info.totalSavings)}). Ship as PREPAID (₹0 COD).`,
      },
    })
  } catch {
    // Slack optional
  }
}

/**
 * Enqueues a transactional WhatsApp message onto the anti-ban Redis queue
 * when ENABLE_WHATSAPP_AUTOMATION=true and records it on the order & audit log.
 */
export async function enqueueOrderWhatsAppMessage(
  container: any,
  params: {
    orderId: string
    phone?: string | null
    type: string
    text: string
  }
): Promise<boolean> {
  const cfg = getWhatsAppConfig()
  if (!cfg.automationEnabled || !params.phone) return false

  try {
    const orderService = container.resolve(Modules.ORDER) as IOrderModuleService
    const order: any = await orderService.retrieveOrder(params.orderId)
    const meta = (order?.metadata || {}) as Record<string, any>
    const splitMode = String(meta.payment_split_mode || "prepaid")
    const checkoutSettings = await getCheckoutSettings(container)

    if (!shouldSendWhatsAppNotification(checkoutSettings.whatsapp_notifications, params.type, splitMode)) {
      console.log(`[enqueueOrderWhatsAppMessage] Skipped ${params.type} (${splitMode}): disabled in admin settings`)
      return false
    }

    const queue = createRedisQueueBackend()
    const res = await enqueueWhatsAppNotification({
      queue,
      phone: params.phone,
      text: params.text,
      type: params.type,
      orderId: params.orderId,
    })
    if (!res.queued) return false

    const logs = Array.isArray(meta.whatsapp_logs) ? meta.whatsapp_logs : []
    await orderService.updateOrders(params.orderId, {
      metadata: {
        ...meta,
        whatsapp_logs: [
          {
            at: new Date().toISOString(),
            type: params.type,
            status: "queued",
            detail: `Scheduled for ${new Date(res.deliverAfter || Date.now()).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
          },
          ...logs,
        ].slice(0, 20),
      },
    })

    await appendAuditLog(container, {
      category: "whatsapp",
      action: `WhatsApp ${params.type}: Queued`,
      status: "success",
      order_id: params.orderId,
      display_id: order?.display_id,
      phone: params.phone,
      message: params.text,
      detail: `Queued for anti-ban delivery`,
    })
    return true
  } catch (err) {
    console.warn("[enqueueOrderWhatsAppMessage] Failed:", err)
    return false
  }
}
