// @ts-ignore
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import {
  sendLuxuryEmail,
  buildLuxuryTemplate,
  buildInfoBox,
  buildParagraph,
  buildStrong,
  buildLink,
  buildList,
  buildSignOff,
  STATUS_EMAIL_BCC,
} from "../util/email"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"

export interface RefundEmailParams {
  email: string
  customerName: string
  displayId: string | number
  currencyCode?: string | null
  refundAmountInr?: number | null
  paidTotalInr?: number | null
  refundId?: string | null
  reason?: string | null
}

function fmtMoney(amt: number, currencyCode?: string | null): string {
  const code = String(currencyCode || "INR").toUpperCase()
  const locale = code === "INR" ? "en-IN" : "en-US"
  return Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    maximumFractionDigits: 2,
  }).format(amt)
}

export async function sendRefundConfirmationEmail(params: RefundEmailParams): Promise<void> {
  const { email, customerName, displayId, currencyCode, refundAmountInr, paidTotalInr, refundId, reason } = params
  if (!email) return
  const fmt = (n: number) => fmtMoney(n, currencyCode)

  const hasAmount = typeof refundAmountInr === "number" && Number.isFinite(refundAmountInr) && refundAmountInr > 0
  const isPartial =
    hasAmount &&
    typeof paidTotalInr === "number" &&
    Number.isFinite(paidTotalInr) &&
    paidTotalInr > 0 &&
    refundAmountInr < paidTotalInr - 0.5

  const refundTypeLabel = isPartial ? "Partial Refund Processed" : "Refund Processed"
  const amountLine = hasAmount ? ` of ${buildStrong(fmt(refundAmountInr))}` : ""

  const detailsRows = [
    hasAmount ? `<p style="font-size: 14px; color: #0F172A; margin: 0 0 8px 0;"><strong>Refund Amount:</strong> ${fmt(refundAmountInr)}</p>` : "",
    isPartial && paidTotalInr ? `<p style="font-size: 13px; color: #4A4A4A; margin: 0 0 8px 0;"><strong>Original Paid Amount:</strong> ${fmt(paidTotalInr)}</p>` : "",
    refundId ? `<p style="font-size: 13px; color: #4A4A4A; margin: 0 0 8px 0;"><strong>Refund Reference:</strong> <span style="font-family: monospace;">${refundId}</span></p>` : "",
    reason ? `<p style="font-size: 13px; color: #4A4A4A; margin: 0 0 8px 0;"><strong>Note:</strong> ${reason}</p>` : "",
    `<p style="font-size: 14px; color: #4A4A4A; margin: 0;">The refund amount will be credited back to your original payment method within <strong>3–5 business days</strong>, depending on your bank&apos;s processing time.</p>`,
  ]
    .filter(Boolean)
    .join("")

  const body = `
    ${buildParagraph(`Dear ${buildStrong(customerName)},`)}

    ${buildParagraph(`We have successfully processed a ${isPartial ? "partial " : ""}refund${amountLine} for your ${buildStrong("Taj Petha")} order ${buildStrong("#" + displayId)}.`)}

    ${buildInfoBox(refundTypeLabel, detailsRows)}

    <h2 style="font-family: 'Georgia', serif; font-size: 14px; font-weight: 400; color: #1A1A1A; margin: 32px 0 16px 0; letter-spacing: 2px; text-transform: uppercase;">What Happens Next</h2>

    ${buildList([
      "Your refund will appear on your UPI / Bank / Card statement within 3–5 business days",
      "You can quote the refund reference above if you check with your bank",
      "Our Agra customer care team is always available if you need any help",
    ])}

    ${buildParagraph(`If you have any questions about this refund, reply to this email or write to ${buildLink("mailto:support@tajpetha.in", "support@tajpetha.in")}.`)}

    ${buildSignOff()}
  `

  await sendLuxuryEmail({
    to: email,
    name: customerName,
    subject: `${refundTypeLabel}${hasAmount ? ` (${fmt(refundAmountInr)})` : ""} - Order #${displayId} - Taj Petha`,
    html: buildLuxuryTemplate(refundTypeLabel, body),
    bcc: STATUS_EMAIL_BCC,
  })
}

export default async function orderRefundedEmail({
  event,
  container,
}: SubscriberArgs<{ order_id?: string; id?: string; amount?: number; reason?: string }>) {
  const payload = (event?.data || {}) as Record<string, any>
  let orderId: string | undefined = payload.order_id
  let paymentAmount: number | undefined = typeof payload.amount === "number" ? payload.amount : undefined
  const reason: string | undefined = typeof payload.reason === "string" ? payload.reason : undefined

  // Medusa v2 emits payment.refunded with { id: "pay_..." }, not order_id
  if (!orderId && typeof payload.id === "string") {
    if (payload.id.startsWith("order_")) {
      orderId = payload.id
    } else {
      try {
        const query = container.resolve("query") as any
        const { data: payments } = await query.graph({
          entity: "payment",
          fields: ["id", "amount", "payment_collection.order.id"],
          filters: { id: payload.id },
        })
        const matched = payments?.[0]
        orderId = matched?.payment_collection?.order?.id
        if (paymentAmount == null && matched?.amount != null) {
          paymentAmount = Number(matched.amount)
        }
      } catch (err) {
        console.warn("[RefundEmail] Could not resolve order from payment ID:", payload.id, err)
      }
    }
  }

  if (!orderId) return

  try {
    const orderService = container.resolve<IOrderModuleService>(Modules.ORDER)
    const order: any = await orderService.retrieveOrder(orderId, {
      select: ["id", "display_id", "email", "total", "currency_code"],
      relations: ["shipping_address"],
    })
    if (!order?.email) return

    const customerName = order.shipping_address?.first_name || order.email.split("@")[0] || "Valued Customer"
    await sendRefundConfirmationEmail({
      email: order.email,
      customerName,
      displayId: order.display_id || order.id,
      currencyCode: order.currency_code,
      refundAmountInr: paymentAmount,
      paidTotalInr: order.total != null ? Number(order.total) : undefined,
      reason,
    })
  } catch (err) {
    console.warn("[RefundEmail] Failed to send refund email for order:", orderId, err)
  }
}

export const config: SubscriberConfig = {
  event: "payment.refunded",
  context: { subscriberId: "order-refunded-email" },
}
