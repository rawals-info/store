import assert from "node:assert/strict"
import {
  buildManualTrackingUrl,
  extractTrackingFromLabels,
  normalizeShipmentLabels,
  parseTracking,
  toEmailSafeThumbnail,
} from "../src/util/tracking-and-email-helpers"
import fs from "node:fs"
import path from "node:path"
import {
  computeRemainingRefundable,
  extractOrderPaymentAndRefundTotals,
  resolveCancelPaymentSummary,
  validateRefundRequest,
} from "../src/util/refund-helpers"
import { computeMilestone } from "../src/util/track-order-helpers"
import { buildBccList, STATUS_EMAIL_BCC } from "../src/util/email"
import {
  DEFAULT_WHATSAPP_NOTIFICATION_PREFS,
  mergeWhatsAppNotificationPrefs,
  shouldSendWhatsAppNotification,
} from "../src/util/whatsapp-prefs"

// T1: Medusa placeholder "#" in tracking_url must NOT hide tracking_number
const raw1 = extractTrackingFromLabels([{ tracking_url: "#", tracking_number: "7D146342958" }])
assert.equal(raw1, "7D146342958", "T1a: should ignore '#' tracking_url")
const t1 = parseTracking(raw1, "dtdc")
assert.equal(t1.courierName, "DTDC Express Air", "T1b: courierName")
assert.equal(t1.trackingNumber, "7D146342958", "T1c: trackingNumber")
assert.equal(t1.trackingUrl, "https://www.aftership.com/track/dtdc/7D146342958", "T1d: trackingUrl")
assert.equal(t1.hasTracking, true, "T1e: hasTracking")

// T2: Bare "#" with empty tracking_number must NEVER render "#"
const raw2 = extractTrackingFromLabels([{ tracking_url: "#", tracking_number: "" }])
assert.equal(raw2, "", "T2a: raw empty")
const t2 = parseTracking("#")
assert.equal(t2.hasTracking, false, "T2b: hasTracking false")
assert.equal(t2.trackingNumber, "Dispatched & Handed Over", "T2c: safe fallback text")
assert.equal(t2.trackingUrl, "", "T2d: no broken # URL")

// T3: Prefix syntax in built-in Medusa modal ("DTDC:7D146342958")
const norm3 = normalizeShipmentLabels([{ tracking_number: "DTDC:7D146342958", tracking_url: "#" }])
assert.equal(norm3.detectedCourierCode, "dtdc", "T3a: detectedCourierCode")
assert.equal(norm3.labels.length, 1, "T3b: 1 normalized label")
assert.equal(norm3.labels[0].tracking_number, "7D146342958", "T3c: clean AWB")
assert.equal(
  norm3.labels[0].tracking_url,
  "https://www.aftership.com/track/dtdc/7D146342958",
  "T3d: replaced '#' with AfterShip DTDC URL"
)

// T4: AfterShip URL path format
const norm4 = normalizeShipmentLabels([
  { tracking_number: "http://aftership.com/track/dtdc/7D146342958?", tracking_url: "#" },
])
assert.equal(norm4.detectedCourierCode, "dtdc", "T4a: AfterShip courier")
assert.equal(norm4.labels[0].tracking_number, "7D146342958", "T4b: AfterShip AWB")
assert.equal(
  norm4.labels[0].tracking_url,
  "https://www.aftership.com/track/dtdc/7D146342958",
  "T4c: Normalized HTTPS URL"
)

// T5: Manual tracking URL builder
assert.equal(
  buildManualTrackingUrl("dtdc", "7D146342958"),
  "https://www.aftership.com/track/dtdc/7D146342958",
  "T5a: default AfterShip DTDC URL"
)
assert.equal(
  buildManualTrackingUrl("dtdc", "7D146342958", "https://www.dtdc.in/tracking.asp?id=7D146342958"),
  "https://www.dtdc.in/tracking.asp?id=7D146342958",
  "T5b: custom tracking URL preserved"
)

// T6: Cloudinary WebP -> JPEG conversion for Zoho/Outlook email clients
assert.equal(
  toEmailSafeThumbnail("https://res.cloudinary.com/demo/image/upload/v1/petha.webp"),
  "https://res.cloudinary.com/demo/image/upload/f_jpg,w_120,q_auto/v1/petha.webp",
  "T6: Cloudinary f_jpg transform"
)

// T7: Relative storefront thumbnail -> absolute HTTPS
assert.equal(
  toEmailSafeThumbnail("/images/petha.webp", "https://tajpetha.in"),
  "https://tajpetha.in/images/petha.webp",
  "T7: Relative path made absolute"
)

// T8: Refund balance calculation with prior Medusa & manual refunds
const balFresh = computeRemainingRefundable({ capturedAmount: 1275 })
assert.equal(balFresh.remainingRefundable, 1275, "T8a: fresh payment")

const balAfter700 = computeRemainingRefundable({
  capturedAmount: 1275,
  medusaRefunds: [{ amount: 700 }],
})
assert.equal(balAfter700.alreadyRefunded, 700, "T8b: medusa refund counted")
assert.equal(balAfter700.remainingRefundable, 575, "T8c: remaining 575")

const balWithManual = computeRemainingRefundable({
  capturedAmount: 1275,
  manualRefundTotalInr: 700,
})
assert.equal(balWithManual.remainingRefundable, 575, "T8d: manual refund #115347 counted")

// T9: Over-refund & invalid refund rejection
assert.equal(validateRefundRequest(0, balFresh).valid, false, "T9a: reject 0")
assert.equal(validateRefundRequest(-50, balFresh).valid, false, "T9b: reject negative")
assert.equal(validateRefundRequest("abc", balFresh).valid, false, "T9c: reject NaN")
assert.equal(validateRefundRequest(600, balAfter700).valid, false, "T9d: reject over remaining 575")
assert.equal(validateRefundRequest(575, balAfter700).valid, true, "T9e: allow exact remaining 575")

const balExhausted = computeRemainingRefundable({
  capturedAmount: 1275,
  medusaRefunds: [{ amount: 700 }, { amount: 575 }],
})
assert.equal(validateRefundRequest(1, balExhausted).valid, false, "T9f: reject when fully refunded")

// C1: #115347 partial refund via metadata (₹700 out of ₹1275) -> MUST NOT claim ₹1275 full refund!
const c1 = resolveCancelPaymentSummary({
  capturedTotal: 1275,
  manualRefundTotalInr: 700,
  orderTotal: 1677.99,
  isPartialCod: false,
})
assert.equal(c1.kind, "partial_refunded", "C1a: partial_refunded")
assert.equal(c1.refundedAmount, 700, "C1b: exact ₹700 refunded")
assert.equal(c1.capturedAmount, 1275, "C1c: ₹1275 captured")

// C2: Medusa partial refund (₹700 out of ₹1275)
const c2 = resolveCancelPaymentSummary({
  capturedTotal: 1275,
  medusaRefundedTotal: 700,
  orderTotal: 1275,
  isPartialCod: false,
})
assert.equal(c2.kind, "partial_refunded", "C2a: medusa partial_refunded")
assert.equal(c2.refundedAmount, 700, "C2b: exact ₹700")

// C3: Full refund processed
const c3 = resolveCancelPaymentSummary({
  capturedTotal: 1275,
  medusaRefundedTotal: 1275,
  orderTotal: 1275,
  isPartialCod: false,
})
assert.equal(c3.kind, "full_refunded", "C3a: full_refunded")
assert.equal(c3.refundedAmount, 1275, "C3b: full ₹1275")

// C4: Prepaid cancelled before any refund issued -> policy review (never blindly promise full refund)
const c4 = resolveCancelPaymentSummary({
  capturedTotal: 1275,
  orderTotal: 1275,
  isPartialCod: false,
})
assert.equal(c4.kind, "prepaid_pending_review", "C4: prepaid_pending_review")

// C5: 50% Advance + 50% COD cancelled before refund
const c5 = resolveCancelPaymentSummary({
  capturedTotal: 500,
  orderTotal: 1000,
  isPartialCod: true,
})
assert.equal(c5.kind, "partial_cod_pending_review", "C5a: partial_cod_pending_review")
assert.equal(c5.unpaidBalance, 500, "C5b: unpaid COD ₹500")

// C6: 100% COD cancelled
const c6 = resolveCancelPaymentSummary({
  capturedTotal: 0,
  orderTotal: 1000,
  isPartialCod: false,
})
assert.equal(c6.kind, "cod_unpaid", "C6: cod_unpaid")

// B1 & B2: Status email BCC ("rawals.info@gmail.com") & deduplication when testing with same email
assert.equal(STATUS_EMAIL_BCC, "rawals.info@gmail.com", "B1a: exact BCC address")
assert.deepEqual(
  buildBccList("customer@example.com", STATUS_EMAIL_BCC),
  [{ email: "rawals.info@gmail.com" }],
  "B1b: BCC added for customer email"
)
assert.equal(
  buildBccList("RAWALS.INFO@gmail.com", STATUS_EMAIL_BCC),
  undefined,
  "B2: skip BCC when recipient is already rawals.info@gmail.com"
)

// E1: Order with p.status === "refunded" & partial ₹700 refund MUST STILL extract ₹700!
const e1 = extractOrderPaymentAndRefundTotals({
  payment_collections: [
    {
      payments: [
        {
          provider_id: "pp_razorpay_razorpay",
          status: "refunded",
          amount: 1275,
          refunds: [{ amount: 700 }],
        },
      ],
    },
  ],
})
assert.equal(e1.capturedTotal, 1275, "E1a: capturedTotal 1275 when status is refunded")
assert.equal(e1.medusaRefundedTotal, 700, "E1b: medusaRefundedTotal 700 when status is refunded")
const e1Summary = resolveCancelPaymentSummary({ ...e1, orderTotal: 1677.99, isPartialCod: false })
assert.equal(e1Summary.kind, "partial_refunded", "E1c: summary is partial_refunded")

// E2: Order with p.status === "captured" & partial ₹700 refund
const e2 = extractOrderPaymentAndRefundTotals({
  payment_collections: [
    {
      payments: [
        {
          provider_id: "pp_razorpay_razorpay",
          status: "captured",
          amount: 1275,
          refunds: [{ amount: 700 }],
        },
      ],
    },
  ],
})
assert.equal(e2.capturedTotal, 1275, "E2a: capturedTotal 1275")
assert.equal(e2.medusaRefundedTotal, 700, "E2b: medusaRefundedTotal 700")

// E3: Order with p.status === "refunded" & two partial refunds totaling ₹1275
const e3 = extractOrderPaymentAndRefundTotals({
  payment_collections: [
    {
      payments: [
        {
          provider_id: "pp_razorpay_razorpay",
          status: "refunded",
          amount: 1275,
          refunds: [{ amount: 700 }, { amount: 575 }],
        },
      ],
    },
  ],
})
const e3Summary = resolveCancelPaymentSummary({ ...e3, orderTotal: 1275, isPartialCod: false })
assert.equal(e3Summary.kind, "full_refunded", "E3: full_refunded")
assert.equal(e3Summary.refundedAmount, 1275, "E3b: ₹1275 refunded")

// E4: Full COD (taj-cod authorized) must report 0 captured & 0 refunded
const e4 = extractOrderPaymentAndRefundTotals({
  payment_collections: [
    {
      payments: [
        {
          provider_id: "pp_taj-cod_taj-cod",
          status: "authorized",
          amount: 1000,
          refunds: [],
        },
      ],
    },
  ],
})
assert.equal(e4.capturedTotal, 0, "E4a: COD not counted as captured")
assert.equal(e4.medusaRefundedTotal, 0, "E4b: COD 0 refunded")

// E5: Cancelled items template must NOT render per-item unit_price
const cancelEmailSrc = fs.readFileSync(
  path.join(__dirname, "../src/subscribers/order-canceled-email.ts"),
  "utf8"
)
assert.equal(
  cancelEmailSrc.includes("it.unit_price"),
  false,
  "E5: Cancelled items must not display un-discounted per-item prices"
)

// W1-W5: Default WhatsApp notification preferences (Order Placed ON, Shipped/OFD/Delivered OFF)
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "delivered", "prepaid"), false, "W1a: delivered prepaid OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "delivered", "full_cod"), false, "W1b: delivered COD OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "dispatched", "prepaid"), false, "W2a: dispatched prepaid OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "dispatched", "partial_50"), false, "W2b: dispatched partial_50 OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "out_for_delivery", "prepaid"), false, "W3a: OFD prepaid OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "out_for_delivery", "full_cod"), false, "W3b: OFD COD OFF by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "order_placed_full_cod", "full_cod"), true, "W4a: order_placed_full_cod ON by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "order_placed_partial_50", "partial_50"), true, "W4b: order_placed_partial_50 ON by default")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "order_placed_prepaid", "prepaid"), true, "W5: order_placed_prepaid ON by default")

// W6-W10: Custom toggles, COD vs Prepaid split, partial merge, and fail-closed unknown type
assert.equal(
  shouldSendWhatsAppNotification({ dispatched_cod: true, dispatched_prepaid: false }, "dispatched", "full_cod"),
  true,
  "W6a: dispatched COD allowed when enabled"
)
assert.equal(
  shouldSendWhatsAppNotification({ dispatched_cod: true, dispatched_prepaid: false }, "dispatched", "prepaid"),
  false,
  "W6b: dispatched prepaid blocked when disabled"
)
assert.equal(
  shouldSendWhatsAppNotification({ delivered_prepaid: true, delivered_cod: false }, "delivered", "prepaid"),
  true,
  "W7a: delivered prepaid allowed when enabled"
)
assert.equal(
  shouldSendWhatsAppNotification({ delivered_prepaid: true, delivered_cod: false }, "delivered", "partial_50"),
  false,
  "W7b: delivered partial_50 blocked when delivered_cod false"
)
assert.equal(
  shouldSendWhatsAppNotification({ order_placed_prepaid: false }, "order_placed_prepaid", "prepaid"),
  false,
  "W8: order_placed_prepaid can be turned OFF"
)
const mergedPartial = mergeWhatsAppNotificationPrefs({ delivered_cod: true })
assert.equal(mergedPartial.delivered_cod, true, "W9a: partial override preserved")
assert.equal(mergedPartial.order_placed_full_cod, true, "W9b: missing keys fall back to defaults")
assert.equal(shouldSendWhatsAppNotification(DEFAULT_WHATSAPP_NOTIFICATION_PREFS, "unknown_type", "prepaid"), false, "W10: unknown type fail-closed")

// TO1-TO3: Track Order milestone & DTDC AfterShip label extraction (#115343)
const to1 = computeMilestone({
  orderStatus: "pending",
  fulfillmentStatus: "fulfilled",
  waybill: "7X124120129",
  courierStatus: "",
  shippedAt: "2026-12-04T10:00:00Z",
  deliveredAt: "2026-12-10T09:50:00Z",
})
assert.equal(to1.step, 5, "TO1a: deliveredAt forces Step 5 even if order.fulfillment_status is fulfilled")
assert.equal(to1.label, "Delivered", "TO1b: label Delivered")

const to2 = computeMilestone({
  orderStatus: "pending",
  fulfillmentStatus: "fulfilled",
  waybill: "7X124120129",
  courierStatus: "",
  shippedAt: "2026-12-04T10:00:00Z",
  deliveredAt: null,
})
assert.equal(to2.step, 3, "TO2a: shippedAt forces Step 3 In Transit")
assert.equal(to2.label, "In Transit", "TO2b: label In Transit")

const to3Raw = extractTrackingFromLabels([
  { tracking_number: "http://aftership.com/track/dtdc/7X124120129", tracking_url: "#" },
])
const to3Parsed = parseTracking(to3Raw)
assert.equal(to3Parsed.courierName, "DTDC Express Air", "TO3a: DTDC Express Air")
assert.equal(to3Parsed.trackingNumber, "7X124120129", "TO3b: clean AWB 7X124120129")
assert.equal(
  to3Parsed.trackingUrl,
  "https://www.aftership.com/track/dtdc/7X124120129",
  "TO3c: clean AfterShip HTTPS URL"
)

console.log("ALL 45+ DISPATCH, SHIPMENT, REFUND, CANCEL, TRACK-ORDER & WHATSAPP TESTS PASSED")
