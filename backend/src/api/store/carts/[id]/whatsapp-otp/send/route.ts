import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { appendAuditLog } from "../../../../../../util/checkout-settings"
import { createRedisQueueBackend } from "../../../../../../util/redis-kv"
import {
  checkEvolutionConnection,
  checkNumberOnWhatsApp,
  getWhatsAppConfig,
  sendEvolutionText,
} from "../../../../../../util/whatsapp"
import { sendCodWhatsappOtp } from "../../../../../../util/whatsapp-otp"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id: cartId } = req.params
  const { phone } = (req.body || {}) as { phone?: string }

  if (!cartId || !phone) {
    return res.status(400).json({ error: "cartId and phone are required." })
  }

  const cfg = getWhatsAppConfig()
  if (!cfg.codOtpEnabled) {
    return res.status(200).json({ ok: true, otp_not_required: true })
  }

  try {
    const store = createRedisQueueBackend()
    const result = await sendCodWhatsappOtp({
      store,
      cartId,
      phone,
      otpSecret: cfg.otpSecret,
      checkReady: () => checkEvolutionConnection(cfg),
      checkOnWhatsApp: (wa) => checkNumberOnWhatsApp(wa, cfg),
      sendText: (wa, text) => sendEvolutionText(wa, text, { typingMs: 1200 }, cfg),
    })

    await appendAuditLog(req.scope, {
      category: "whatsapp",
      action: result.ok ? "COD WhatsApp OTP Sent" : "COD WhatsApp OTP Skipped/Blocked",
      status: result.ok ? "success" : "warning",
      cart_id: cartId,
      phone,
      detail: `Cart ${cartId}: ${result.ok ? "OTP dispatched" : result.error}`,
    })

    if (!result.ok) {
      const status = result.fallbackRequired
        ? 422
        : result.cooldownSeconds
        ? 429
        : 400
      return res.status(status).json(result)
    }
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      fallbackRequired: true,
      error: "WhatsApp verification unavailable. Please use 50% Advance or Online Prepaid.",
    })
  }
}
