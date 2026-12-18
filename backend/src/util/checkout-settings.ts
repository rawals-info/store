import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IStoreModuleService } from "@medusajs/framework/types"
import { checkDelhiveryPincode } from "./delhivery"
import {
  DEFAULT_WHATSAPP_NOTIFICATION_PREFS,
  mergeWhatsAppNotificationPrefs,
  type WhatsAppNotificationPrefs,
} from "./whatsapp-prefs"

export interface CheckoutSettings {
  prepaid_enabled: boolean
  prepaid_discount_percent: number
  partial_cod_enabled: boolean
  full_cod_enabled: boolean
  cod_fee_amount: number
  transit_protection_enabled: boolean
  transit_protection_percent: number
  cod_risk_auto_block: boolean
  blocked_phones: string
  announcement_enabled: boolean
  announcement_text: string
  whatsapp_notifications: WhatsAppNotificationPrefs
  intl_enabled: boolean
  intl_shipping_markup_percent: number
  intl_tare_weight_grams: number
  intl_free_shipping_threshold_usd: number
  intl_usd_inr_rate: number
  intl_fx_sync?: IntlFxSyncStatus
}

export interface IntlFxSyncStatus {
  status: "success" | "failed" | "manual"
  raw_rate?: number
  effective_rate: number
  last_attempt_at?: string
  last_success_at?: string
  next_sync_at?: string
  error?: string
  is_manual_override?: boolean
}

export interface AuditLogEntry {
  id: string
  timestamp: string
  category: "delhivery" | "shiprocket" | "cod_risk" | "settings" | "webhook" | "shiprocket_webhook" | "whatsapp"
  action: string
  status: "success" | "warning" | "error"
  order_id?: string
  cart_id?: string
  display_id?: string | number
  customer_name?: string
  phone?: string
  message?: string
  waybill?: string
  detail: string
}

export const DEFAULT_CHECKOUT_SETTINGS: CheckoutSettings = {
  prepaid_enabled: true,
  prepaid_discount_percent: 5,
  partial_cod_enabled: true,
  full_cod_enabled: true,
  cod_fee_amount: 99,
  transit_protection_enabled: true,
  transit_protection_percent: 2,
  cod_risk_auto_block: true,
  blocked_phones: "",
  announcement_enabled: true,
  announcement_text:
    "NEW: 50% Advance + Cash on Delivery Available · Pay 100% Online for Extra 5% OFF!",
  whatsapp_notifications: { ...DEFAULT_WHATSAPP_NOTIFICATION_PREFS },
  intl_enabled: true,
  intl_shipping_markup_percent: 20,
  intl_tare_weight_grams: 250,
  intl_free_shipping_threshold_usd: 499,
  intl_usd_inr_rate: 85,
  intl_fx_sync: {
    status: "success",
    effective_rate: 85,
    is_manual_override: false,
  },
}

async function getPrimaryStore(container: any): Promise<any | null> {
  const storeService = container.resolve(Modules.STORE) as IStoreModuleService
  const stores = await storeService.listStores({}, { take: 1 })
  return stores?.[0] || null
}

export async function getCheckoutSettings(container: any): Promise<CheckoutSettings> {
  try {
    const store = await getPrimaryStore(container)
    const saved = (store?.metadata?.checkout_settings || {}) as Partial<CheckoutSettings>
    return {
      ...DEFAULT_CHECKOUT_SETTINGS,
      ...saved,
      whatsapp_notifications: mergeWhatsAppNotificationPrefs(saved.whatsapp_notifications),
    }
  } catch {
    return { ...DEFAULT_CHECKOUT_SETTINGS }
  }
}

export async function updateCheckoutSettings(
  container: any,
  patch: Partial<CheckoutSettings>,
  options?: { skipAuditLog?: boolean }
): Promise<CheckoutSettings> {
  const storeService = container.resolve(Modules.STORE) as IStoreModuleService
  const store = await getPrimaryStore(container)
  if (!store) throw new Error("Primary Medusa store not found")

  const current = (store.metadata?.checkout_settings || {}) as Partial<CheckoutSettings>
  const nowIso = new Date().toISOString()
  const prevRate = Number(current.intl_usd_inr_rate ?? DEFAULT_CHECKOUT_SETTINGS.intl_usd_inr_rate)
  const nextRate = patch.intl_usd_inr_rate !== undefined ? Number(patch.intl_usd_inr_rate) : prevRate

  let nextFxSync = patch.intl_fx_sync ?? current.intl_fx_sync ?? DEFAULT_CHECKOUT_SETTINGS.intl_fx_sync
  if (
    !patch.intl_fx_sync &&
    patch.intl_usd_inr_rate !== undefined &&
    Number.isFinite(nextRate) &&
    nextRate > 0 &&
    Math.abs(nextRate - prevRate) > 0.0001
  ) {
    nextFxSync = {
      ...(current.intl_fx_sync || {}),
      status: "manual",
      effective_rate: nextRate,
      last_attempt_at: nowIso,
      next_sync_at:
        current.intl_fx_sync?.next_sync_at ||
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      is_manual_override: true,
    }
  }

  const merged: CheckoutSettings = {
    ...DEFAULT_CHECKOUT_SETTINGS,
    ...current,
    ...patch,
    intl_fx_sync: nextFxSync,
    whatsapp_notifications: mergeWhatsAppNotificationPrefs({
      ...(current.whatsapp_notifications || {}),
      ...(patch.whatsapp_notifications || {}),
    }),
  }

  await storeService.updateStores(store.id, {
    metadata: {
      ...(store.metadata || {}),
      checkout_settings: merged,
    },
  })

  if (!options?.skipAuditLog) {
    await appendAuditLog(container, {
      category: "settings",
      action: "Checkout Settings Updated",
      status: "success",
      detail: `Full COD: ${merged.full_cod_enabled ? "ON" : "OFF"}, 50% Split: ${merged.partial_cod_enabled ? "ON" : "OFF"}, Prepaid Disc: ${merged.prepaid_discount_percent}%, COD Fee: ₹${merged.cod_fee_amount}`,
    })
  }

  return merged
}

export async function getAuditLogs(container: any): Promise<AuditLogEntry[]> {
  try {
    const store = await getPrimaryStore(container)
    const logs = store?.metadata?.delhivery_audit_logs
    return Array.isArray(logs) ? logs : []
  } catch {
    return []
  }
}

export async function appendAuditLog(
  container: any,
  entry: Omit<AuditLogEntry, "id" | "timestamp">
): Promise<void> {
  try {
    const storeService = container.resolve(Modules.STORE) as IStoreModuleService
    const store = await getPrimaryStore(container)
    if (!store) return

    const existing = Array.isArray(store.metadata?.delhivery_audit_logs)
      ? (store.metadata.delhivery_audit_logs as AuditLogEntry[])
      : []

    const nextEntry: AuditLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    }

    const updated = [nextEntry, ...existing].slice(0, 100)

    await storeService.updateStores(store.id, {
      metadata: {
        ...(store.metadata || {}),
        delhivery_audit_logs: updated,
      },
    })
  } catch (err) {
    console.warn("[appendAuditLog] Failed:", err)
  }
}

/**
 * Evaluates internal COD fraud / RTO risk based on past Taj Petha orders, phone blacklist,
 * and address/phone sanity checks. Zero external API cost.
 */
export async function evaluateCodRisk(
  container: any,
  input: { phone?: string; email?: string; address?: string; pin?: string; orderTotal?: number }
): Promise<{
  riskLevel: "LOW" | "MEDIUM" | "HIGH"
  allowFullCod: boolean
  reasons: string[]
  pastRtoCount: number
}> {
  const settings = await getCheckoutSettings(container)
  const reasons: string[] = []
  let pastRtoCount = 0

  const digits = (input.phone || "").replace(/\D/g, "").slice(-10)
  const blockedList = (settings.blocked_phones || "")
    .split(/[\s,;]+/)
    .map((p) => p.replace(/\D/g, "").slice(-10))
    .filter((p) => p.length >= 10)

  if (digits && blockedList.includes(digits)) {
    reasons.push("Phone number is on COD blacklist")
  }

  // Phone sanity checks (all identical digits or sequential dummy numbers)
  if (digits.length === 10 && (/^(\d)\1{9}$/.test(digits) || digits === "1234567890")) {
    reasons.push("Suspicious phone number pattern")
  }

  if (input.address && input.address.trim().length < 10) {
    reasons.push("Incomplete delivery address")
  }

  if ((input.orderTotal || 0) > 3000) {
    reasons.push("High-value Full COD order (> ₹3,000)")
  }

  // Check historical orders in Postgres for past cancellations / RTOs
  if (digits.length === 10 || input.email) {
    try {
      const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
      const res = await pg.raw(
        `SELECT o.id, o.status, o.metadata
         FROM "order" o
         LEFT JOIN order_address oa ON oa.id = o.shipping_address_id
         WHERE o.deleted_at IS NULL
           AND (
             (? != '' AND RIGHT(REGEXP_REPLACE(COALESCE(oa.phone, ''), '[^0-9]', '', 'g'), 10) = ?)
             OR (? != '' AND LOWER(o.email) = LOWER(?))
           )
         ORDER BY o.created_at DESC
         LIMIT 20`,
        [digits, digits, input.email || "", input.email || ""]
      )

      const rows = res?.rows || []
      for (const row of rows) {
        const dlvStatus = String(row?.metadata?.delhivery_status || "").toLowerCase()
        if (
          row.status === "canceled" ||
          dlvStatus.includes("rto") ||
          dlvStatus.includes("cancel") ||
          dlvStatus.includes("undelivered")
        ) {
          pastRtoCount += 1
        }
      }

      if (pastRtoCount >= 2) {
        reasons.push(`Customer has ${pastRtoCount} past cancelled/RTO orders`)
      } else if (pastRtoCount === 1) {
        reasons.push("1 previous cancelled/RTO order on record")
      }
    } catch (err) {
      console.warn("[evaluateCodRisk] Order history lookup warning:", err)
    }
  }

  const isBlacklisted = digits ? blockedList.includes(digits) : false

  // Check Delhivery live Pincode COD serviceability & ODA status
  let delhiveryCodBlocked = false
  if (input.pin) {
    const dlvPin = await checkDelhiveryPincode(input.pin)
    if (dlvPin.checked) {
      if (!dlvPin.serviceable || !dlvPin.cod_allowed) {
        delhiveryCodBlocked = true
        reasons.push(`Delhivery: COD not available for PIN ${input.pin}`)
      } else if (dlvPin.is_oda) {
        reasons.push(`Delhivery: Remote/ODA area (PIN ${input.pin})`)
      }
    }
  }

  const isHighRisk =
    isBlacklisted ||
    delhiveryCodBlocked ||
    pastRtoCount >= 2 ||
    reasons.includes("Suspicious phone number pattern")
  const riskLevel: "LOW" | "MEDIUM" | "HIGH" = isHighRisk
    ? "HIGH"
    : reasons.length > 0
    ? "MEDIUM"
    : "LOW"

  const allowFullCod = settings.cod_risk_auto_block ? !isHighRisk : true

  return {
    riskLevel,
    allowFullCod,
    reasons,
    pastRtoCount,
  }
}
