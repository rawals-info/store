import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { appendAuditLog } from "../../../util/checkout-settings"
import { buildTrackOrderUrl } from "../../../util/order-notifications"
import {
  getWhatsAppConfig,
  normalizeIndianPhone,
  sendEvolutionText,
} from "../../../util/whatsapp"

export type WhatsAppCommand = "CONFIRM" | "TRACK" | "CANCEL" | null

export function parseWhatsAppCommand(rawText: string): WhatsAppCommand {
  const t = String(rawText || "").trim().toUpperCase()
  if (!t) return null
  if (t === "1" || t === "YES" || t === "CONFIRM" || t === "OK") return "CONFIRM"
  if (t === "TRACK" || t === "STATUS" || t === "ORDER") return "TRACK"
  if (t === "2" || t === "CANCEL" || t === "NO") return "CANCEL"
  return null
}

/**
 * POST /webhooks/whatsapp
 * Handles inbound customer replies from Evolution API (MESSAGES_UPSERT).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const cfg = getWhatsAppConfig()
  if (cfg.webhookSecret) {
    const incoming =
      (req.headers["x-whatsapp-secret"] as string) ||
      (req.headers["apikey"] as string) ||
      (req.query?.secret as string) ||
      ""
    if (incoming !== cfg.webhookSecret) {
      return res.status(401).json({ error: "Unauthorized WhatsApp webhook" })
    }
  }

  try {
    const body = (req.body || {}) as any
    const data = body?.data || body
    const key = data?.key || {}
    if (key?.fromMe) {
      return res.status(200).json({ status: "ignored_self" })
    }

    const remoteJid = String(key?.remoteJid || data?.sender || "")
    const norm = normalizeIndianPhone(remoteJid.split("@")[0])
    const text =
      data?.message?.conversation ||
      data?.message?.extendedTextMessage?.text ||
      data?.text ||
      ""

    const command = parseWhatsAppCommand(text)
    if (!norm || !command) {
      return res.status(200).json({ status: "ignored" })
    }

    const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
    const matchRes = await pg.raw(
      `SELECT o.id, o.display_id, o.email, o.status, o.fulfillment_status, o.metadata
       FROM "order" o
       LEFT JOIN order_address oa ON oa.id = o.shipping_address_id
       WHERE o.deleted_at IS NULL
         AND RIGHT(REGEXP_REPLACE(COALESCE(oa.phone, ''), '[^0-9]', '', 'g'), 10) = ?
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [norm.phone10]
    )

    const row = matchRes?.rows?.[0]
    if (!row) {
      return res.status(200).json({ status: "no_order_found" })
    }

    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    const meta = (row.metadata || {}) as Record<string, any>
    const waLogs = Array.isArray(meta.whatsapp_logs) ? meta.whatsapp_logs : []
    const nowIso = new Date().toISOString()

    if (command === "CONFIRM") {
      await orderService.updateOrders(row.id, {
        metadata: {
          ...meta,
          cod_confirmed_whatsapp: true,
          cod_confirmed_at: nowIso,
          whatsapp_logs: [
            {
              at: nowIso,
              type: "inbound_confirm",
              status: "replied",
              detail: `Customer confirmed COD via WhatsApp ("${text.trim()}")`,
            },
            ...waLogs,
          ].slice(0, 20),
        },
      })

      await sendEvolutionText(
        norm.waNumber,
        `Thank you! Your Taj Petha Order #${row.display_id} is confirmed for dispatch. Track anytime: ${buildTrackOrderUrl(norm.phone10)}`,
        { typingMs: 1200 },
        cfg
      )
    } else if (command === "TRACK") {
      const trackUrl = buildTrackOrderUrl(norm.phone10)
      const statusText =
        meta.shiprocket_status || meta.delhivery_status || row.fulfillment_status || "Confirmed"
      await sendEvolutionText(
        norm.waNumber,
        `Taj Petha Order #${row.display_id} status: ${statusText}.\nView live updates: ${trackUrl}`,
        { typingMs: 1200 },
        cfg
      )
    } else if (command === "CANCEL") {
      await orderService.updateOrders(row.id, {
        metadata: {
          ...meta,
          cancel_requested_whatsapp: true,
          cancel_requested_at: nowIso,
          whatsapp_logs: [
            {
              at: nowIso,
              type: "inbound_cancel",
              status: "warning",
              detail: `Customer requested cancellation via WhatsApp ("${text.trim()}")`,
            },
            ...waLogs,
          ].slice(0, 20),
        },
      })
      await sendEvolutionText(
        norm.waNumber,
        `We received your cancellation request for Order #${row.display_id}. Our team will check dispatch status and update you shortly.`,
        { typingMs: 1200 },
        cfg
      )
    }

    await appendAuditLog(req.scope, {
      category: "whatsapp",
      action: `Inbound WhatsApp: ${command}`,
      status: command === "CANCEL" ? "warning" : "success",
      order_id: row.id,
      detail: `Order #${row.display_id} (+91${norm.phone10}) replied "${text.trim()}"`,
    })

    return res.status(200).json({ status: "ok", command, order_id: row.id })
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Webhook error" })
  }
}
