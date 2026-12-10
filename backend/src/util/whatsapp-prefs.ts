export interface WhatsAppNotificationPrefs {
  order_placed_prepaid: boolean
  order_placed_partial_50: boolean
  order_placed_full_cod: boolean
  dispatched_prepaid: boolean
  dispatched_cod: boolean
  out_for_delivery_prepaid: boolean
  out_for_delivery_cod: boolean
  delivered_prepaid: boolean
  delivered_cod: boolean
}

export const DEFAULT_WHATSAPP_NOTIFICATION_PREFS: WhatsAppNotificationPrefs = {
  order_placed_prepaid: true,
  order_placed_partial_50: true,
  order_placed_full_cod: true,
  dispatched_prepaid: false,
  dispatched_cod: false,
  out_for_delivery_prepaid: false,
  out_for_delivery_cod: false,
  delivered_prepaid: false,
  delivered_cod: false,
}

export function mergeWhatsAppNotificationPrefs(
  raw?: Partial<WhatsAppNotificationPrefs> | null
): WhatsAppNotificationPrefs {
  const merged = { ...DEFAULT_WHATSAPP_NOTIFICATION_PREFS }
  if (!raw || typeof raw !== "object") return merged
  for (const key of Object.keys(DEFAULT_WHATSAPP_NOTIFICATION_PREFS) as Array<
    keyof WhatsAppNotificationPrefs
  >) {
    if (typeof raw[key] === "boolean") {
      merged[key] = raw[key] as boolean
    }
  }
  return merged
}

export function shouldSendWhatsAppNotification(
  prefs: Partial<WhatsAppNotificationPrefs> | undefined | null,
  type: string,
  paymentSplitMode?: string | null
): boolean {
  const p = mergeWhatsAppNotificationPrefs(prefs)
  const mode = String(paymentSplitMode || "prepaid").toLowerCase()
  const isCod = mode === "full_cod" || mode === "partial_50" || mode === "partial_cod"

  switch (type) {
    case "order_placed_prepaid":
      return p.order_placed_prepaid
    case "order_placed_partial_50":
      return p.order_placed_partial_50
    case "order_placed_full_cod":
      return p.order_placed_full_cod
    case "order_placed":
      return isCod
        ? mode === "partial_50" || mode === "partial_cod"
          ? p.order_placed_partial_50
          : p.order_placed_full_cod
        : p.order_placed_prepaid
    case "dispatched":
      return isCod ? p.dispatched_cod : p.dispatched_prepaid
    case "out_for_delivery":
      return isCod ? p.out_for_delivery_cod : p.out_for_delivery_prepaid
    case "delivered":
      return isCod ? p.delivered_cod : p.delivered_prepaid
    default:
      return false
  }
}
