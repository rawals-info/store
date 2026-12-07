import { getWhatsAppConfig, normalizeIndianPhone } from "./whatsapp"
import type { KeyValueStore } from "./whatsapp-otp"

export interface QueuedWhatsAppJob {
  id: string
  orderId?: string
  type: string
  waNumber: string
  phone10: string
  text: string
  deliverAfter: number
  createdAt: number
}

const QUEUE_KEY = "wa_outbound_queue"
const IST_OFFSET_MS = 5.5 * 3600 * 1000

export function getIstDateParts(ms: number): {
  year: number
  month: number
  day: number
  hour: number
  dateStr: string
} {
  const ist = new Date(ms + IST_OFFSET_MS)
  const year = ist.getUTCFullYear()
  const month = ist.getUTCMonth() + 1
  const day = ist.getUTCDate()
  const hour = ist.getUTCHours()
  const pad = (n: number) => String(n).padStart(2, "0")
  return {
    year,
    month,
    day,
    hour,
    dateStr: `${year}-${pad(month)}-${pad(day)}`,
  }
}

/**
 * Quiet hours: only send background notifications between 09:00 and 21:00 IST.
 * Outside that window, schedule for 09:00 IST (+ jitter).
 */
export function computeDeliverAfter(nowMs: number, jitterMs: number): number {
  const { year, month, day, hour } = getIstDateParts(nowMs)
  if (hour >= 9 && hour < 21) {
    return nowMs + jitterMs
  }
  const nextDayOffset = hour >= 21 ? 1 : 0
  const targetUtcMs =
    Date.UTC(year, month - 1, day + nextDayOffset, 9, 0, 0) - IST_OFFSET_MS
  return targetUtcMs + jitterMs
}

export interface QueueBackend extends KeyValueStore {
  rpush(key: string, value: string): Promise<void>
  lrange(key: string, start: number, stop: number): Promise<string[]>
  lset(key: string, index: number, value: string): Promise<void>
  lrem(key: string, count: number, value: string): Promise<void>
}

export async function enqueueWhatsAppNotification(params: {
  queue: QueueBackend
  phone: string
  text: string
  type: string
  orderId?: string
  nowMs?: number
  jitterMs?: number
}): Promise<{ queued: boolean; deliverAfter?: number; reason?: string }> {
  const norm = normalizeIndianPhone(params.phone)
  if (!norm) {
    return { queued: false, reason: "Invalid phone number" }
  }
  const now = params.nowMs ?? Date.now()
  const jitter =
    params.jitterMs ?? (15000 + Math.floor(Math.random() * 30000)) // 15-45s jitter
  const deliverAfter = computeDeliverAfter(now, jitter)

  const job: QueuedWhatsAppJob = {
    id: `wa_${now}_${Math.random().toString(36).slice(2, 7)}`,
    orderId: params.orderId,
    type: params.type,
    waNumber: norm.waNumber,
    phone10: norm.phone10,
    text: params.text,
    deliverAfter,
    createdAt: now,
  }

  await params.queue.rpush(QUEUE_KEY, JSON.stringify(job))
  return { queued: true, deliverAfter }
}

export async function processDueWhatsAppJobs(params: {
  queue: QueueBackend
  sendText: (waNumber: string, text: string, opts?: { typingMs?: number }) => Promise<{ ok: boolean; error?: string }>
  dailyLimit?: number
  nowMs?: number
  maxPerTick?: number
  onSent?: (job: QueuedWhatsAppJob, res: { ok: boolean; error?: string }) => Promise<void>
}): Promise<{ processed: number; skippedCap: boolean }> {
  const locked = await params.queue.setNx("wa_queue_lock", "1", 55)
  if (!locked) return { processed: 0, skippedCap: false }

  try {
    const now = params.nowMs ?? Date.now()
    const limit = params.dailyLimit ?? getWhatsAppConfig().dailyLimit
    const { dateStr } = getIstDateParts(now)
    const capKey = `wa_daily_sent:${dateStr}`
    const currentSent = Number((await params.queue.get(capKey)) || 0)

    if (currentSent >= limit) {
      return { processed: 0, skippedCap: true }
    }

    const rawItems = await params.queue.lrange(QUEUE_KEY, 0, 25)
    let processed = 0
    const maxTick = params.maxPerTick ?? 3

    for (const raw of rawItems) {
      if (processed >= maxTick) break
      if (currentSent + processed >= limit) {
        return { processed, skippedCap: true }
      }
      let job: QueuedWhatsAppJob
      try {
        job = JSON.parse(raw)
      } catch {
        await params.queue.lrem(QUEUE_KEY, 1, raw)
        continue
      }
      if (job.deliverAfter > now) continue

      await params.queue.lrem(QUEUE_KEY, 1, raw)
      const res = await params.sendText(job.waNumber, job.text, { typingMs: 2500 })
      if (res.ok) {
        await params.queue.incrWithTtl(capKey, 172800)
      }
      if (params.onSent) {
        await params.onSent(job, res)
      }
      processed++
    }

    return { processed, skippedCap: false }
  } finally {
    await params.queue.del("wa_queue_lock")
  }
}
