import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { ICartModuleService } from "@medusajs/framework/types"
import { appendAuditLog } from "../../../../../../util/checkout-settings"
import { createRedisQueueBackend } from "../../../../../../util/redis-kv"
import { getWhatsAppConfig } from "../../../../../../util/whatsapp"
import { verifyCodWhatsappOtp } from "../../../../../../util/whatsapp-otp"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id: cartId } = req.params
  const { phone, otp } = (req.body || {}) as { phone?: string; otp?: string }

  if (!cartId || !phone || !otp) {
    return res.status(400).json({ error: "cartId, phone, and 4-digit otp are required." })
  }

  const cfg = getWhatsAppConfig()
  try {
    const store = createRedisQueueBackend()
    const result = await verifyCodWhatsappOtp({
      store,
      cartId,
      phone,
      otp,
      otpSecret: cfg.otpSecret,
    })

    if (!result.ok) {
      await appendAuditLog(req.scope, {
        category: "whatsapp",
        action: "COD WhatsApp OTP Failed",
        status: "warning",
        detail: `Cart ${cartId}: ${result.error}`,
      })
      return res.status(400).json(result)
    }

    const cartService = req.scope.resolve<ICartModuleService>(Modules.CART)
    const cart: any = await cartService.retrieveCart(cartId)
    await cartService.updateCarts(cartId, {
      metadata: {
        ...(cart?.metadata || {}),
        whatsapp_verified_phone: result.phone10,
        whatsapp_verified_at: new Date().toISOString(),
      },
    })

    await appendAuditLog(req.scope, {
      category: "whatsapp",
      action: "COD WhatsApp OTP Verified",
      status: "success",
      cart_id: cartId,
      phone: `+91${result.phone10}`,
      detail: `Cart ${cartId} verified for +91${result.phone10}`,
    })

    return res.status(200).json({ ok: true, verified_phone: result.phone10 })
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: "Verification failed. Please try again." })
  }
}
