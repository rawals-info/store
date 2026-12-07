import { MedusaContainer, IOrderModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { appendAuditLog } from "../util/checkout-settings"
import { createRedisQueueBackend } from "../util/redis-kv"
import { getWhatsAppConfig, sendEvolutionText } from "../util/whatsapp"
import { processDueWhatsAppJobs } from "../util/whatsapp-queue"

/**
 * Drains due WhatsApp notifications one-by-one from the Redis anti-ban queue.
 */
export default async function processWhatsAppQueueJob(container: MedusaContainer) {
  const cfg = getWhatsAppConfig()
  if (!cfg.automationEnabled) return

  const queue = createRedisQueueBackend()
  const orderService = container.resolve<IOrderModuleService>(Modules.ORDER)

  await processDueWhatsAppJobs({
    queue,
    dailyLimit: cfg.dailyLimit,
    sendText: (wa, text, opts) => sendEvolutionText(wa, text, opts, cfg),
    onSent: async (job, res) => {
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
                  status: res.ok ? "sent" : "failed",
                  detail: res.ok ? `Sent to +${job.waNumber}` : res.error || "Send failed",
                },
                ...logs,
              ].slice(0, 20),
            },
          })
        } catch {}
      }

      await appendAuditLog(container, {
        category: "whatsapp",
        action: `WhatsApp ${job.type}: ${res.ok ? "Sent" : "Failed"}`,
        status: res.ok ? "success" : "warning",
        order_id: job.orderId,
        detail: res.ok ? `Sent to +${job.waNumber}` : res.error || "Send failed",
      })
    },
  })
}

export const config = {
  name: "process-whatsapp-queue",
  schedule: "* * * * *",
}
