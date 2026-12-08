import {
  buildDeliveredWhatsAppMessage,
  buildOrderDispatchedWhatsAppMessage,
  buildOrderPlacedWhatsAppMessage,
  buildOutForDeliveryWhatsAppMessage,
  normalizeIndianPhone,
} from "../whatsapp"
import {
  sendCodWhatsappOtp,
  verifyCodWhatsappOtp,
} from "../whatsapp-otp"
import {
  computeDeliverAfter,
  enqueueWhatsAppNotification,
  getIstDateParts,
  processDueWhatsAppJobs,
  type QueueBackend,
} from "../whatsapp-queue"
import { parseWhatsAppCommand } from "../../api/webhooks/whatsapp/route"
import { isOutForDeliveryStatus, buildTrackOrderUrl } from "../order-notifications"
import { orderMatchesContact } from "../cod-prepaid"

function createMemoryQueueStore(): QueueBackend {
  const kv = new Map<string, string>()
  const lists = new Map<string, string[]>()
  return {
    async get(k) {
      return kv.get(k) ?? null
    },
    async set(k, v) {
      kv.set(k, v)
    },
    async setNx(k, v) {
      if (kv.has(k)) return false
      kv.set(k, v)
      return true
    },
    async del(k) {
      kv.delete(k)
    },
    async incrWithTtl(k) {
      const next = Number(kv.get(k) || 0) + 1
      kv.set(k, String(next))
      return next
    },
    async rpush(k, v) {
      const arr = lists.get(k) || []
      arr.push(v)
      lists.set(k, arr)
    },
    async lrange(k, start, stop) {
      const arr = lists.get(k) || []
      return arr.slice(start, stop + 1)
    },
    async lset(k, idx, v) {
      const arr = lists.get(k) || []
      arr[idx] = v
      lists.set(k, arr)
    },
    async lrem(k, _count, v) {
      const arr = lists.get(k) || []
      const idx = arr.indexOf(v)
      if (idx !== -1) arr.splice(idx, 1)
      lists.set(k, arr)
    },
  }
}

describe("WhatsApp Normalization, OTP, Queue, Templates & Webhook", () => {
  test("1. normalizeIndianPhone handles +91, 0, spaces and rejects dummy numbers", () => {
    expect(normalizeIndianPhone("+91 98765 43210")).toEqual({
      phone10: "9876543210",
      waNumber: "919876543210",
    })
    expect(normalizeIndianPhone("09876543210")).toEqual({
      phone10: "9876543210",
      waNumber: "919876543210",
    })
    expect(normalizeIndianPhone("1111111111")).toBeNull()
    expect(normalizeIndianPhone("1234567890")).toBeNull()
    expect(normalizeIndianPhone("98765")).toBeNull()
  })

  test("2. COD OTP send & verify happy path + wrong OTP attempts + double-tap lock", async () => {
    const store = createMemoryQueueStore()
    let lastSentText = ""
    const baseNow = Date.UTC(2026, 11, 7, 10, 0, 0)

    const sendRes = await sendCodWhatsappOtp({
      store,
      cartId: "cart_1",
      phone: "+91 9876543210",
      otpSecret: "test_secret",
      checkReady: async () => true,
      checkOnWhatsApp: async () => true,
      sendText: async (_wa, text) => {
        lastSentText = text
        return { ok: true }
      },
      nowMs: baseNow,
    })
    expect(sendRes.ok).toBe(true)
    expect(sendRes.remainingSends).toBe(2)

    // Double-tap lock should block immediate second request
    const dupRes = await sendCodWhatsappOtp({
      store,
      cartId: "cart_1",
      phone: "9876543210",
      otpSecret: "test_secret",
      checkReady: async () => true,
      checkOnWhatsApp: async () => true,
      sendText: async () => ({ ok: true }),
      nowMs: baseNow + 1000,
    })
    expect(dupRes.ok).toBe(false)

    // Wrong OTP fails with remaining attempts
    const badVerify = await verifyCodWhatsappOtp({
      store,
      cartId: "cart_1",
      phone: "9876543210",
      otp: "0000",
      otpSecret: "test_secret",
    })
    expect(badVerify.ok).toBe(false)
    expect(badVerify.error).toContain("4 attempt")

    // Extract real 4-digit OTP from WhatsApp text and verify
    const otpMatch = lastSentText.match(/\*(\d{4})\*/)
    expect(otpMatch).not.toBeNull()
    const goodVerify = await verifyCodWhatsappOtp({
      store,
      cartId: "cart_1",
      phone: "9876543210",
      otp: otpMatch![1],
      otpSecret: "test_secret",
    })
    expect(goodVerify).toEqual({ ok: true, phone10: "9876543210" })
    expect(await store.get("wa_verified:cart_1")).toBe("9876543210")
    expect(await store.get(`wa_daily_sent:${getIstDateParts(baseNow).dateStr}`)).toBe("1")

    // Missing/invalid phone should NOT trigger fallbackRequired
    const missingPhone = await sendCodWhatsappOtp({
      store,
      cartId: "cart_empty",
      phone: "+91",
      otpSecret: "test_secret",
      checkReady: async () => true,
      checkOnWhatsApp: async () => true,
      sendText: async () => ({ ok: true }),
      nowMs: baseNow,
    })
    expect(missingPhone.ok).toBe(false)
    expect(missingPhone.fallbackRequired).toBe(false)
  })

  test("3. COD OTP enforces 60s cooldown, max 3 cart sends, and graceful fallback", async () => {
    const store = createMemoryQueueStore()
    let t = Date.UTC(2026, 11, 7, 10, 0, 0)

    // Offline Evolution API triggers graceful fallback
    const offlineRes = await sendCodWhatsappOtp({
      store,
      cartId: "cart_off",
      phone: "9876543210",
      otpSecret: "s",
      checkReady: async () => false,
      checkOnWhatsApp: async () => true,
      sendText: async () => ({ ok: true }),
      nowMs: t,
    })
    expect(offlineRes.ok).toBe(false)
    expect(offlineRes.fallbackRequired).toBe(true)

    // Max 3 sends per cart after cooldowns
    for (let i = 0; i < 3; i++) {
      await store.del("wa_otp_lock:cart_max")
      const r = await sendCodWhatsappOtp({
        store,
        cartId: "cart_max",
        phone: "9876500001",
        otpSecret: "s",
        checkReady: async () => true,
        checkOnWhatsApp: async () => true,
        sendText: async () => ({ ok: true }),
        nowMs: t + i * 65_000,
      })
      expect(r.ok).toBe(true)
    }

    await store.del("wa_otp_lock:cart_max")
    const fourth = await sendCodWhatsappOtp({
      store,
      cartId: "cart_max",
      phone: "9876500001",
      otpSecret: "s",
      checkReady: async () => true,
      checkOnWhatsApp: async () => true,
      sendText: async () => ({ ok: true }),
      nowMs: t + 3 * 65_000,
    })
    expect(fourth.ok).toBe(false)
    expect(fourth.fallbackRequired).toBe(true)
  })

  test("4. Anti-ban queue respects quiet hours (9 AM - 9 PM IST) & daily cap", async () => {
    // 23:30 IST -> must schedule for 09:00 IST next day
    const istOffset = 5.5 * 3600 * 1000
    const night2330Ist = Date.UTC(2026, 11, 7, 23, 30, 0) - istOffset
    const deliverAt = computeDeliverAfter(night2330Ist, 20_000)
    const parts = getIstDateParts(deliverAt)
    expect(parts.hour).toBe(9)
    expect(parts.day).toBe(8)

    // Daytime 14:00 IST -> delivers at now + jitter
    const day1400Ist = Date.UTC(2026, 11, 7, 14, 0, 0) - istOffset
    expect(computeDeliverAfter(day1400Ist, 15_000)).toBe(day1400Ist + 15_000)

    // Daily cap enforcement
    const queue = createMemoryQueueStore()
    for (let i = 0; i < 3; i++) {
      await enqueueWhatsAppNotification({
        queue,
        phone: "9876543210",
        text: `msg ${i}`,
        type: "test",
        nowMs: day1400Ist,
        jitterMs: 0,
      })
    }
    const sent: string[] = []
    const res = await processDueWhatsAppJobs({
      queue,
      dailyLimit: 2,
      nowMs: day1400Ist + 1000,
      maxPerTick: 5,
      sendText: async (_wa, text) => {
        sent.push(text)
        return { ok: true }
      },
    })
    expect(res.processed).toBe(2)
    expect(res.skippedCap).toBe(true)
    expect(sent).toHaveLength(2)
  })

  test("5. Payment-mode templates, webhook command parser, OFD & contact matching", () => {
    const codMsg = buildOrderPlacedWhatsAppMessage({
      customerName: "Sid",
      displayId: 115346,
      paymentSplitMode: "full_cod",
      total: 581,
      codDue: 581,
      advancePaid: 0,
      prepaidSavings: 125,
      codFeeSaved: 99,
      discountPercent: 5,
      trackUrl: "https://tajpetha.in/in/track-order?contact=9876543210",
    })
    expect(codMsg).toContain("Reply *1* to confirm")
    expect(codMsg).toContain("save ₹125")

    const partialMsg = buildOrderPlacedWhatsAppMessage({
      customerName: "Sid",
      displayId: 115346,
      paymentSplitMode: "partial_50",
      total: 581,
      codDue: 290,
      advancePaid: 291,
      trackUrl: "https://tajpetha.in/in/track-order?contact=9876543210",
    })
    expect(partialMsg).toContain("₹291 advance")
    expect(partialMsg).toContain("Remaining payable on delivery: ₹290")

    const prepaidMsg = buildOrderPlacedWhatsAppMessage({
      customerName: "Sid",
      displayId: 115346,
      paymentSplitMode: "prepaid",
      total: 456,
      codDue: 0,
      advancePaid: 456,
      trackUrl: "https://tajpetha.in/in/track-order?contact=9876543210",
    })
    expect(prepaidMsg).toContain("₹456 Paid Online")

    expect(
      buildOutForDeliveryWhatsAppMessage({
        customerName: "Sid",
        displayId: 115346,
        courierName: "Delhivery Air",
        codDue: 0,
        trackingUrl: "https://tajpetha.in/in/track-order",
      })
    ).not.toContain("keep ₹")

    expect(
      buildOrderDispatchedWhatsAppMessage({
        customerName: "Sid",
        displayId: 115346,
        courierName: "Delhivery Air",
        waybill: "76222810000066",
        trackingUrl: "https://www.delhivery.com/track/package/76222810000066",
        trackPageUrl: "https://tajpetha.in/in/track-order",
      })
    ).toContain("AWB: 76222810000066")

    expect(buildDeliveredWhatsAppMessage({ customerName: "Sid", displayId: 115346 })).toContain("delivered")

    expect(parseWhatsAppCommand("1")).toBe("CONFIRM")
    expect(parseWhatsAppCommand("YES")).toBe("CONFIRM")
    expect(parseWhatsAppCommand("track")).toBe("TRACK")
    expect(parseWhatsAppCommand("cancel")).toBe("CANCEL")
    expect(parseWhatsAppCommand("hello")).toBeNull()

    expect(isOutForDeliveryStatus("Out for Delivery")).toBe(true)
    expect(isOutForDeliveryStatus("OFD")).toBe(true)
    expect(isOutForDeliveryStatus("In Transit")).toBe(false)
    expect(buildTrackOrderUrl("9876543210")).toContain("/track-order?contact=9876543210")

    expect(
      orderMatchesContact(
        { email: "User@Gmail.com", shipping_address: { phone: "+919876543210" } },
        "user@gmail.com"
      )
    ).toBe(true)
    expect(
      orderMatchesContact(
        { email: "User@Gmail.com", shipping_address: { phone: "+919876543210" } },
        "9876543210"
      )
    ).toBe(true)
  })
})
