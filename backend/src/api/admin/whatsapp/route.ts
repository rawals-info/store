import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import {
  appendAuditLog,
  getAuditLogs,
  getCheckoutSettings,
  updateCheckoutSettings,
} from "../../../util/checkout-settings"
import {
  mergeWhatsAppNotificationPrefs,
  type WhatsAppNotificationPrefs,
} from "../../../util/whatsapp-prefs"
import { createRedisQueueBackend } from "../../../util/redis-kv"
import {
  checkEvolutionConnection,
  getWhatsAppConfig,
  sendEvolutionText,
} from "../../../util/whatsapp"
import {
  getIstDateParts,
  processDueWhatsAppJobs,
  type QueuedWhatsAppJob,
} from "../../../util/whatsapp-queue"

/**
 * GET /admin/whatsapp
 * Returns Evolution API status, daily cap usage, queued/scheduled jobs, and WhatsApp audit logs.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const cfg = getWhatsAppConfig()
  const now = Date.now()
  const ist = getIstDateParts(now)
  const isQuietHours = ist.hour < 9 || ist.hour >= 21

  let connected = false
  let dailySent = 0
  let queuedJobs: any[] = []

  try {
    connected = await checkEvolutionConnection(cfg)
  } catch {
    connected = false
  }

  try {
    const queue = createRedisQueueBackend()
    dailySent = Number((await queue.get(`wa_daily_sent:${ist.dateStr}`)) || 0)
    const rawQueue = await queue.lrange("wa_outbound_queue", 0, 100)
    const parsed: QueuedWhatsAppJob[] = rawQueue
      .map((r) => {
        try {
          return JSON.parse(r) as QueuedWhatsAppJob
        } catch {
          return null
        }
      })
      .filter(Boolean) as QueuedWhatsAppJob[]

    // Enrich with order display_id & customer name if orderId exists
    const orderIds = Array.from(
      new Set(parsed.map((j) => j.orderId).filter(Boolean) as string[])
    )
    const orderMap = new Map<string, { display_id: number; customer: string }>()
    if (orderIds.length > 0) {
      const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
      const ordRes = await pg.raw(
        `SELECT o.id, o.display_id, COALESCE(oa.first_name || ' ' || COALESCE(oa.last_name, ''), o.email, '') AS customer
         FROM "order" o
         LEFT JOIN order_address oa ON oa.id = o.shipping_address_id
         WHERE o.id = ANY(?)`,
        [orderIds]
      )
      for (const row of ordRes?.rows || []) {
        orderMap.set(row.id, {
          display_id: row.display_id,
          customer: String(row.customer || "").trim(),
        })
      }
    }

    queuedJobs = parsed.map((j) => ({
      ...j,
      display_id: j.orderId ? orderMap.get(j.orderId)?.display_id : undefined,
      customer_name: j.orderId ? orderMap.get(j.orderId)?.customer : undefined,
      due_now: j.deliverAfter <= now,
    }))
  } catch {
    // Redis optional if offline locally
  }

  const allLogs = await getAuditLogs(req.scope)
  const whatsappLogs = allLogs.filter((l) => l.category === "whatsapp")
  const checkoutSettings = await getCheckoutSettings(req.scope)

  return res.status(200).json({
    config: {
      automation_enabled: cfg.automationEnabled,
      cod_otp_enabled: cfg.codOtpEnabled,
      instance: cfg.instance || "(not set)",
      configured: Boolean(cfg.baseUrl && cfg.instance && cfg.apiKey),
      daily_limit: cfg.dailyLimit,
    },
    status: {
      connected,
      daily_sent: dailySent,
      is_quiet_hours: isQuietHours,
      ist_hour: ist.hour,
    },
    notification_prefs: checkoutSettings.whatsapp_notifications,
    queued: queuedJobs,
    logs: whatsappLogs,
  })
}

/**
 * POST /admin/whatsapp
 * Triggers immediate processing of due queued WhatsApp jobs.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const cfg = getWhatsAppConfig()
  if (!cfg.automationEnabled) {
    return res.status(400).json({ error: "ENABLE_WHATSAPP_AUTOMATION is not enabled." })
  }

  const queue = createRedisQueueBackend()
  const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
  const result = await processDueWhatsAppJobs({
    queue,
    dailyLimit: cfg.dailyLimit,
    sendText: (wa, text, opts) => sendEvolutionText(wa, text, opts, cfg),
    onSent: async (job, sendRes) => {
      if (job.orderId) {
        try {
          const order: any = await orderService.retrieveOrder(job.orderId)
          const meta = (order?.metadata || {}) as Record<string, any>
          const logs = Array.isArray(meta.whatsapp_logs) ? meta.whatsapp_logs : []
          await orderService.updateOrders(job.orderId, {
            metadata: {
              ...meta,
              whatsapp_logs: [
                {
                  at: new Date().toISOString(),
                  type: job.type,
                  status: sendRes.ok ? "sent" : "failed",
                  detail: sendRes.ok ? `Sent to +${job.waNumber}` : sendRes.error || "Send failed",
                },
                ...logs,
              ].slice(0, 20),
            },
          })
        } catch {}
      }

      await appendAuditLog(req.scope, {
        category: "whatsapp",
        action: `WhatsApp ${job.type}: ${sendRes.ok ? "Sent" : "Failed"}`,
        status: sendRes.ok ? "success" : "warning",
        order_id: job.orderId,
        phone: `+${job.waNumber}`,
        message: job.text,
        detail: sendRes.ok ? `Sent to +${job.waNumber}` : sendRes.error || "Send failed",
      })
    },
  })

  return res.status(200).json(result)
}

/**
 * PATCH /admin/whatsapp
 * Updates per-event & per-payment-mode WhatsApp notification toggles.
 */
export async function PATCH(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body || {}) as {
    whatsapp_notifications?: Partial<WhatsAppNotificationPrefs>
  }

  if (!body.whatsapp_notifications || typeof body.whatsapp_notifications !== "object") {
    return res.status(400).json({ error: "Missing whatsapp_notifications payload" })
  }

  const current = await getCheckoutSettings(req.scope)
  const nextPrefs = mergeWhatsAppNotificationPrefs({
    ...current.whatsapp_notifications,
    ...body.whatsapp_notifications,
  })

  const updated = await updateCheckoutSettings(req.scope, {
    whatsapp_notifications: nextPrefs,
  })

  const enabledList = Object.entries(updated.whatsapp_notifications)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k)
    .join(", ")

  await appendAuditLog(req.scope, {
    category: "whatsapp",
    action: "WhatsApp Notification Controls Updated",
    status: "success",
    detail: enabledList ? `Enabled: ${enabledList}` : "All order status WhatsApp messages disabled",
  })

  return res.status(200).json({
    ok: true,
    notification_prefs: updated.whatsapp_notifications,
  })
}
