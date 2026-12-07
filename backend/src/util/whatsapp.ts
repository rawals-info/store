import axios from "axios"

export interface WhatsAppConfig {
  automationEnabled: boolean
  codOtpEnabled: boolean
  baseUrl: string
  instance: string
  apiKey: string
  dailyLimit: number
  otpSecret: string
  webhookSecret: string
}

export function getWhatsAppConfig(): WhatsAppConfig {
  return {
    automationEnabled: process.env.ENABLE_WHATSAPP_AUTOMATION === "true",
    codOtpEnabled: process.env.ENABLE_WHATSAPP_COD_OTP === "true",
    baseUrl: (process.env.EVOLUTION_API_URL || "").replace(/\/+$/, ""),
    instance: (process.env.EVOLUTION_INSTANCE || "").trim(),
    apiKey: (process.env.EVOLUTION_API_KEY || "").trim(),
    dailyLimit: Math.max(1, Number(process.env.WHATSAPP_DAILY_LIMIT || 80)),
    otpSecret:
      process.env.WHATSAPP_OTP_SECRET ||
      process.env.JWT_SECRET ||
      "taj_petha_wa_otp_secret",
    webhookSecret: (process.env.WHATSAPP_WEBHOOK_SECRET || "").trim(),
  }
}

export function normalizeIndianPhone(
  raw?: string | null
): { phone10: string; waNumber: string } | null {
  const digits = String(raw || "").replace(/\D/g, "")
  if (digits.length < 10) return null
  const phone10 = digits.slice(-10)
  // Reject obvious dummy numbers (all same digit or 1234567890) or non-Indian mobile prefixes (< 6)
  if (
    /^(\d)\1{9}$/.test(phone10) ||
    phone10 === "1234567890" ||
    !/^[6-9]\d{9}$/.test(phone10)
  ) {
    return null
  }
  return { phone10, waNumber: `91${phone10}` }
}

export async function checkEvolutionConnection(
  cfg: WhatsAppConfig = getWhatsAppConfig()
): Promise<boolean> {
  if (!cfg.baseUrl || !cfg.instance || !cfg.apiKey) return false
  try {
    const { data } = await axios.get(
      `${cfg.baseUrl}/instance/connectionState/${encodeURIComponent(cfg.instance)}`,
      {
        headers: { apikey: cfg.apiKey },
        timeout: 5000,
      }
    )
    const state = String(
      data?.instance?.state || data?.state || ""
    ).toLowerCase()
    return state === "open" || state === "connected"
  } catch {
    return false
  }
}

export async function checkNumberOnWhatsApp(
  waNumber: string,
  cfg: WhatsAppConfig = getWhatsAppConfig()
): Promise<boolean> {
  if (!cfg.baseUrl || !cfg.instance || !cfg.apiKey) return false
  try {
    const { data } = await axios.post(
      `${cfg.baseUrl}/chat/whatsappNumbers/${encodeURIComponent(cfg.instance)}`,
      { numbers: [waNumber] },
      {
        headers: { apikey: cfg.apiKey, "Content-Type": "application/json" },
        timeout: 6000,
      }
    )
    const list = Array.isArray(data) ? data : data?.data || []
    const match = list.find(
      (item: any) =>
        String(item?.number || item?.jid || "").includes(waNumber)
    )
    return Boolean(match?.exists ?? true)
  } catch {
    return false
  }
}

export async function sendEvolutionText(
  waNumber: string,
  text: string,
  opts?: { typingMs?: number },
  cfg: WhatsAppConfig = getWhatsAppConfig()
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  if (!cfg.baseUrl || !cfg.instance || !cfg.apiKey) {
    return { ok: false, error: "Evolution API not configured" }
  }
  try {
    const typingMs = opts?.typingMs ?? 0
    if (typingMs > 0) {
      await axios
        .post(
          `${cfg.baseUrl}/chat/sendPresence/${encodeURIComponent(cfg.instance)}`,
          { number: waNumber, presence: "composing", delay: typingMs },
          {
            headers: { apikey: cfg.apiKey, "Content-Type": "application/json" },
            timeout: 4000,
          }
        )
        .catch(() => {})
      await new Promise((r) => setTimeout(r, Math.min(typingMs, 4000)))
    }

    const { data } = await axios.post(
      `${cfg.baseUrl}/message/sendText/${encodeURIComponent(cfg.instance)}`,
      { number: waNumber, text },
      {
        headers: { apikey: cfg.apiKey, "Content-Type": "application/json" },
        timeout: 12000,
      }
    )
    return { ok: true, messageId: data?.key?.id || data?.id || undefined }
  } catch (err: any) {
    return {
      ok: false,
      error: err?.response?.data?.message || err?.message || "Send failed",
    }
  }
}

export function buildCodOtpMessage(otp: string): string {
  return [
    `Your Taj Petha verification code is *${otp}*.`,
    ``,
    `Enter this code at checkout to confirm your Cash on Delivery order. Valid for 10 minutes.`,
    `If you did not request this, please ignore this message.`,
  ].join("\n")
}

export function buildOrderPlacedWhatsAppMessage(params: {
  customerName: string
  displayId: string | number
  paymentSplitMode: "full_cod" | "partial_50" | "prepaid"
  total: number
  codDue: number
  advancePaid: number
  prepaidSavings?: number
  codFeeSaved?: number
  discountPercent?: number
  trackUrl: string
}): string {
  const name = params.customerName || "Customer"
  if (params.paymentSplitMode === "full_cod") {
    const savingsLine =
      params.prepaidSavings && params.prepaidSavings > 0
        ? `Or pay online before dispatch to save ₹${Math.round(params.prepaidSavings)} (₹${Math.round(params.codFeeSaved || 0)} COD fee waived + ${params.discountPercent || 5}% off):\n${params.trackUrl}`
        : `Track your order or pay online anytime:\n${params.trackUrl}`
    return [
      `Namaste ${name}, thank you for ordering from Taj Petha Agra (Order #${params.displayId}).`,
      ``,
      `Amount payable on delivery: ₹${Math.round(params.codDue)}`,
      ``,
      `Reply *1* to confirm your order for dispatch.`,
      savingsLine,
    ].join("\n")
  }

  if (params.paymentSplitMode === "partial_50") {
    return [
      `Namaste ${name}, we received your ₹${Math.round(params.advancePaid)} advance for Taj Petha Order #${params.displayId}.`,
      ``,
      `Remaining payable on delivery: ₹${Math.round(params.codDue)}`,
      ``,
      `Your fresh batch is being packed in Agra. Track status or pay the balance online anytime:`,
      params.trackUrl,
    ].join("\n")
  }

  return [
    `Namaste ${name}, thank you for your Taj Petha Order #${params.displayId} (₹${Math.round(params.total)} Paid Online).`,
    ``,
    `Your order is queued for priority dispatch within 24 hours from Agra. Track live status:`,
    params.trackUrl,
  ].join("\n")
}

export function buildOrderDispatchedWhatsAppMessage(params: {
  customerName: string
  displayId: string | number
  courierName: string
  waybill: string
  trackingUrl: string
  trackPageUrl: string
}): string {
  return [
    `Namaste ${params.customerName || "Customer"}, your Taj Petha Order #${params.displayId} has been dispatched.`,
    ``,
    `Courier: ${params.courierName}`,
    `AWB: ${params.waybill}`,
    ``,
    `Track live: ${params.trackingUrl || params.trackPageUrl}`,
  ].join("\n")
}

export function buildOutForDeliveryWhatsAppMessage(params: {
  customerName: string
  displayId: string | number
  courierName: string
  codDue: number
  trackingUrl: string
}): string {
  const codLine =
    params.codDue > 0
      ? `\nPlease keep ₹${Math.round(params.codDue)} ready in cash or UPI for the delivery partner.`
      : ""
  return [
    `Namaste ${params.customerName || "Customer"}, your Taj Petha Order #${params.displayId} is out for delivery today via ${params.courierName}.${codLine}`,
    ``,
    `Live tracking: ${params.trackingUrl}`,
  ].join("\n")
}

export function buildDeliveredWhatsAppMessage(params: {
  customerName: string
  displayId: string | number
}): string {
  return `Namaste ${params.customerName || "Customer"}, your Taj Petha Order #${params.displayId} has been delivered. Thank you for ordering from Taj Petha Agra.`
}
