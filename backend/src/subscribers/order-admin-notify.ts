import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"
import type {
  INotificationModuleService,
  IOrderModuleService,
} from "@medusajs/framework/types"

import {
  sendLuxuryEmail,
  buildLuxuryTemplate,
  buildHeroStatusCard,
  buildParagraph,
  buildStrong,
  buildSignOff,
} from "../util/email"

/**
 * Notify administrators whenever a customer places a new order.
 */
export default async function orderAdminNotify({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve("logger") as any

  const ADMIN_EMAIL = process.env.ADMIN_EMAIL
  if (!ADMIN_EMAIL) {
    logger?.warn?.(
      "ADMIN_EMAIL env var not set – orderAdminNotify will skip sending admin emails."
    )
  }

  try {
    const orderService = container.resolve<IOrderModuleService>(Modules.ORDER)
    const notificationService = container.resolve<INotificationModuleService>(
      Modules.NOTIFICATION
    )

    let order: any = null
    const maxAttempts = 6
    const delays = [0, 5000, 10000, 15000, 20000, 25000]

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        if (delays[attempt] > 0) {
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              delays[attempt] - (attempt > 0 ? delays[attempt - 1] : 0)
            )
          )
        }

        order = await orderService.retrieveOrder(event.data.id, {
          select: [
            "subtotal",
            "shipping_total",
            "tax_total",
            "discount_total",
            "total",
            "currency_code",
            "email",
            "display_id",
            "created_at",
            "metadata",
          ],
          relations: ["items", "shipping_address", "billing_address"],
        })
        break
      } catch (error) {
        if (attempt === maxAttempts - 1) throw error
      }
    }

    if (!order) return

    const asNumber = (val: any): number => {
      if (val == null) return 0
      if (typeof val === "number") return val
      if (typeof val === "string") return parseFloat(val)
      if (typeof val.toNumber === "function") return val.toNumber()
      if (typeof val.value !== "undefined") return Number(val.value)
      return Number(val)
    }

    const fmt = (amt: number) =>
      Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: order.currency_code?.toUpperCase?.() ?? "INR",
      }).format(amt)

    const items: any[] = (Array.isArray(order.items) ? order.items : []).filter(
      (i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
    )
    const displayId = order.display_id ? `${order.display_id}` : order.id

    const itemsHtml = items
      .map((it: any, index: number) => {
        const lineTotal = asNumber(it.total ?? it.unit_price * it.quantity)
        const variantInfo = it.variant_title || it.variant_sku || ""
        const variantDisplay =
          variantInfo && variantInfo !== "Default variant" && variantInfo !== it.title
            ? `<div style="font-size: 11px; color: #64748B;">Pack: <strong>${variantInfo}</strong></div>`
            : ""
        const isLast = index === items.length - 1

        return `
          <tr>
            <td style="padding: 12px 16px; ${isLast ? "" : "border-bottom: 1px solid #EAE3D9;"}">
              <table width="100%" border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="36" valign="top">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background-color: #FEF3C7; text-align: center; line-height: 32px; font-size: 16px;">
                      🍬
                    </div>
                  </td>
                  <td style="padding-left: 10px;">
                    <div style="font-family: 'Cormorant Garamond', Georgia, serif; font-size: 16px; font-weight: 700; color: #0F172A;">
                      ${it.title}
                    </div>
                    ${variantDisplay}
                    <div style="font-size: 11px; color: #64748B;">Qty: <strong>${it.quantity}</strong></div>
                  </td>
                  <td align="right" valign="top">
                    <div style="font-family: monospace; font-size: 14px; font-weight: 700; color: #0F172A;">
                      ${fmt(lineTotal)}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>`
      })
      .join("")

    const addr = order.shipping_address || {}
    const addressText = [
      [addr.first_name, addr.last_name].filter(Boolean).join(" "),
      addr.address_1,
      addr.address_2,
      `${addr.city ?? ""} ${addr.postal_code ?? ""}`.trim(),
      addr.country_code ? addr.country_code.toUpperCase() : undefined,
      addr.phone ? `📞 Phone: ${addr.phone}` : undefined,
      order.email ? `✉️ Email: ${order.email}` : undefined,
    ]
      .filter(Boolean)
      .join("<br>")

    const grandTotal = asNumber(order.total)

    if (ADMIN_EMAIL) {
      const body = `
        <!-- Admin Status Header -->
        <div style="text-align: center; margin-bottom: 26px;">
          <div style="display: inline-block; background-color: #FEF3C7; color: #92400E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 4px 12px; border-radius: 9999px; margin-bottom: 12px;">
            New Storefront Order &bull; #${displayId} (${fmt(grandTotal)})
          </div>
          <h1 style="margin: 0 0 8px 0; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 30px; font-weight: 700; color: #0F172A; line-height: 1.2;">
            New Customer Order Received
          </h1>
          <p style="margin: 0 auto; font-size: 14px; color: #64748B; line-height: 1.6; max-width: 460px;">
            A new customer order has been confirmed on the storefront and is ready for dispatch preparation in Agra.
          </p>
          ${(() => {
            const meta = (order.metadata || {}) as Record<string, any>
            const mode = meta.payment_split_mode || "prepaid"
            const codDue = asNumber(meta.cod_balance_due || 0)
            const prot = meta.transit_protection ? " | 🛡️ TRANSIT PROTECTION (EXTRA CUSHIONING)" : ""
            const giftHtml = (meta.is_gift || meta.gift_message || meta.hide_gift_prices)
              ? `<div style="margin-top:10px;background:#FFFBEB;border:1.5px solid #F59E0B;color:#78350F;font-size:12px;padding:10px 14px;border-radius:8px;text-align:left;">
                  <strong>🎁 GIFT ORDER</strong>${meta.hide_gift_prices ? ' &bull; <strong style="color:#B91C1C;">DO NOT INCLUDE PRICE INVOICE INSIDE BOX</strong>' : ""}
                  ${meta.gift_message ? `<div style="margin-top:4px;font-style:italic;">Gift Note: &ldquo;${String(meta.gift_message)}&rdquo;</div>` : ""}
                </div>`
              : ""
            return `<div style="margin-top:10px;display:inline-block;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-size:12px;font-weight:700;padding:4px 12px;border-radius:6px;">Mode: ${mode.toUpperCase()}${codDue > 0 ? ` (COD Collect: ${fmt(codDue)})` : " (100% Prepaid)"}${prot}</div>${giftHtml}`
          })()}
        </div>

        <!-- Order Items Breakdown -->
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 10px;">
          <tr>
            <td>
              <span style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.8px;">
                Items to Pack
              </span>
            </td>
          </tr>
        </table>

        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background: #FFFFFF; border-radius: 10px; border: 1px solid #E2E8F0; overflow: hidden; margin-bottom: 18px;">
          ${itemsHtml}
        </table>

        <!-- Customer & Delivery Address Card -->
        <div style="background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 10px; padding: 18px 20px; margin-bottom: 18px;">
          <div style="font-size: 11px; font-weight: 700; color: #92400E; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 8px;">
            Customer &amp; Shipping Details
          </div>
          <div style="font-size: 13px; color: #1E293B; line-height: 1.6;">
            ${addressText}
          </div>
        </div>

        <div style="text-align: center; margin: 24px 0;">
          <a href="${(process.env.ADMIN_URL || process.env.MEDUSA_BACKEND_URL || "https://taj-medusa-server.aws.ramason.in").replace(/\/+$/, "")}/app/orders/${order.id}" class="cta-button">
            Open Order in Medusa Admin &rarr;
          </a>
        </div>

        ${buildSignOff("Taj Petha Store Admin")}
      `

      await sendLuxuryEmail({
        to: ADMIN_EMAIL,
        subject: `New Order #${displayId} Received (${fmt(grandTotal)}) - Taj Petha`,
        html: buildLuxuryTemplate("New Order Received", body, "Store Admin Notification"),
      })
    }

    if (notificationService) {
      await notificationService.createNotifications({
        to: ADMIN_EMAIL ?? "admin",
        channel: "feed",
        template: "admin-order-placed",
        data: {
          order_id: order.id,
          display_id: order.display_id,
          total: order.total,
          currency_code: order.currency_code,
          customer_email: order.email,
        },
      })
    }
  } catch (error) {
    logger?.error?.(
      `[AdminNotify] Failed to send notification for order ${event.data.id}:`,
      error
    )
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
  context: { subscriberId: "order-admin-notify" },
}