import assert from "node:assert/strict"
import {
  buildManualTrackingUrl,
  extractTrackingFromLabels,
  normalizeShipmentLabels,
  parseTracking,
  toEmailSafeThumbnail,
} from "../src/util/tracking-and-email-helpers"
import {
  computeRemainingRefundable,
  validateRefundRequest,
} from "../src/util/refund-helpers"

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

console.log("ALL 15 DISPATCH, SHIPMENT & REFUND TEST CASES PASSED")
