import crypto from "crypto"
import { buildCodOtpMessage, normalizeIndianPhone } from "./whatsapp"
import { getIstDateParts } from "./whatsapp-queue"

export interface KeyValueStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds: number): Promise<void>
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>
  del(key: string): Promise<void>
  incrWithTtl(key: string, ttlSeconds: number): Promise<number>
}

const OTP_TTL_SEC = 600 // 10 minutes
const VERIFIED_TTL_SEC = 7200 // 2 hours
const COOLDOWN_SEC = 60
const MAX_CART_SENDS = 3
const MAX_DAILY_PHONE_SENDS = 5
const MAX_VERIFY_ATTEMPTS = 5

export function hashOtp(otp: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(otp).digest("hex")
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex")
  const bufB = Buffer.from(b, "hex")
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export interface SendOtpDeps {
  store: KeyValueStore
  cartId: string
  phone: string
  otpSecret: string
  checkReady: () => Promise<boolean>
  checkOnWhatsApp: (waNumber: string) => Promise<boolean>
  sendText: (waNumber: string, text: string) => Promise<{ ok: boolean; error?: string }>
  nowMs?: number
}

export async function sendCodWhatsappOtp(deps: SendOtpDeps): Promise<{
  ok: boolean
  cooldownSeconds?: number
  remainingSends?: number
  fallbackRequired?: boolean
  error?: string
}> {
  const norm = normalizeIndianPhone(deps.phone)
  if (!norm) {
    return {
      ok: false,
      fallbackRequired: false,
      error: "Please enter a valid 10-digit Indian mobile number in Contact Details above.",
    }
  }

  const now = deps.nowMs ?? Date.now()
  const lockKey = `wa_otp_lock:${deps.cartId}`
  const locked = await deps.store.setNx(lockKey, "1", 5)
  if (!locked) {
    return {
      ok: false,
      cooldownSeconds: COOLDOWN_SEC,
      error: "OTP request already in progress. Please wait a moment.",
    }
  }

  const otpKey = `wa_otp:${deps.cartId}:${norm.phone10}`
  const existingRaw = await deps.store.get(otpKey)
  const existing = existingRaw ? (JSON.parse(existingRaw) as any) : null

  if (existing) {
    const elapsedSec = Math.floor((now - Number(existing.lastSentAt || 0)) / 1000)
    if (elapsedSec < COOLDOWN_SEC) {
      return {
        ok: false,
        cooldownSeconds: COOLDOWN_SEC - elapsedSec,
        error: `Please wait ${COOLDOWN_SEC - elapsedSec}s before requesting another OTP.`,
      }
    }
    if (Number(existing.sentCount || 0) >= MAX_CART_SENDS) {
      return {
        ok: false,
        fallbackRequired: true,
        error: "Maximum OTP attempts reached for this order. Please use 50% Advance or Online Prepaid.",
      }
    }
  }

  const dayKey = `wa_daily_otp:${norm.phone10}:${new Date(now).toISOString().slice(0, 10)}`
  const dailyCountRaw = await deps.store.get(dayKey)
  if (Number(dailyCountRaw || 0) >= MAX_DAILY_PHONE_SENDS) {
    return {
      ok: false,
      fallbackRequired: true,
      error: "Daily WhatsApp OTP limit reached for this number. Please use 50% Advance or Online Prepaid.",
    }
  }

  const ready = await deps.checkReady()
  if (!ready) {
    return {
      ok: false,
      fallbackRequired: true,
      error: "WhatsApp verification is temporarily offline. Please use 50% Advance or Online Prepaid.",
    }
  }

  const onWa = await deps.checkOnWhatsApp(norm.waNumber)
  if (!onWa) {
    return {
      ok: false,
      fallbackRequired: true,
      error: "This mobile number is not active on WhatsApp. Please use 50% Advance or Online Prepaid.",
    }
  }

  const otp = String(crypto.randomInt(1000, 10000))
  const sendRes = await deps.sendText(norm.waNumber, buildCodOtpMessage(otp))
  if (!sendRes.ok) {
    return {
      ok: false,
      fallbackRequired: true,
      error: "Could not deliver WhatsApp OTP right now. Please use 50% Advance or Online Prepaid.",
    }
  }

  const sentCount = Number(existing?.sentCount || 0) + 1
  await deps.store.set(
    otpKey,
    JSON.stringify({
      hash: hashOtp(otp, deps.otpSecret),
      attempts: 0,
      sentCount,
      lastSentAt: now,
    }),
    OTP_TTL_SEC
  )
  await deps.store.incrWithTtl(dayKey, 86400)
  const istDayKey = `wa_daily_sent:${getIstDateParts(now).dateStr}`
  await deps.store.incrWithTtl(istDayKey, 172800)

  return {
    ok: true,
    cooldownSeconds: COOLDOWN_SEC,
    remainingSends: Math.max(0, MAX_CART_SENDS - sentCount),
  }
}

export async function verifyCodWhatsappOtp(deps: {
  store: KeyValueStore
  cartId: string
  phone: string
  otp: string
  otpSecret: string
}): Promise<{ ok: boolean; phone10?: string; error?: string }> {
  const norm = normalizeIndianPhone(deps.phone)
  if (!norm) {
    return { ok: false, error: "Invalid mobile number." }
  }

  const cleanOtp = String(deps.otp || "").replace(/\D/g, "")
  if (cleanOtp.length !== 4) {
    return { ok: false, error: "Please enter the 4-digit OTP from WhatsApp." }
  }

  const otpKey = `wa_otp:${deps.cartId}:${norm.phone10}`
  const raw = await deps.store.get(otpKey)
  if (!raw) {
    return { ok: false, error: "OTP expired or not requested. Please send a new code." }
  }

  const record = JSON.parse(raw) as {
    hash: string
    attempts: number
    sentCount: number
    lastSentAt: number
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    await deps.store.del(otpKey)
    return { ok: false, error: "Too many incorrect attempts. Please request a new OTP." }
  }

  const candidateHash = hashOtp(cleanOtp, deps.otpSecret)
  if (!safeEqualHex(candidateHash, record.hash)) {
    record.attempts += 1
    await deps.store.set(otpKey, JSON.stringify(record), OTP_TTL_SEC)
    const left = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts)
    return {
      ok: false,
      error: left > 0 ? `Incorrect OTP. ${left} attempt(s) remaining.` : "Too many incorrect attempts. Request a new OTP.",
    }
  }

  await deps.store.del(otpKey)
  await deps.store.set(`wa_verified:${deps.cartId}`, norm.phone10, VERIFIED_TTL_SEC)
  return { ok: true, phone10: norm.phone10 }
}
