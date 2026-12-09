import assert from "node:assert/strict"
import {
  buildManualTrackingUrl,
  extractTrackingFromLabels,
  parseTracking,
  toEmailSafeThumbnail,
} from "../src/util/tracking-and-email-helpers"
import { validateRefundAmountInr } from "../src/api/admin/orders/[id]/razorpay-refund/route"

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

// T3: Prefix syntax in core Medusa modal ("DTDC:7D146342958")
const t3 = parseTracking("DTDC:7D146342958")
assert.equal(t3.courierName, "DTDC Express Air", "T3a: DTDC prefix")
assert.equal(t3.trackingNumber, "7D146342958", "T3b: AWB extracted")
assert.equal(t3.trackingUrl, "https://www.aftership.com/track/dtdc/7D146342958", "T3c: AfterShip DTDC URL")

// T4: AfterShip URL path format
const t4 = parseTracking("http://aftership.com/track/dtdc/7D146342958?")
assert.equal(t4.courierName, "DTDC Express Air", "T4a: AfterShip courier")
assert.equal(t4.trackingNumber, "7D146342958", "T4b: AfterShip AWB")
assert.equal(t4.trackingUrl, "https://www.aftership.com/track/dtdc/7D146342958", "T4c: Normalized HTTPS URL")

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

// T8 & T9: Refund amount validation & exact paise conversion
assert.equal(validateRefundAmountInr(0).valid, false, "T8a: reject 0")
assert.equal(validateRefundAmountInr(-50).valid, false, "T8b: reject negative")
assert.equal(validateRefundAmountInr("abc").valid, false, "T8c: reject NaN")
assert.equal(validateRefundAmountInr(0.5).valid, false, "T8d: reject < ₹1")
const t9 = validateRefundAmountInr(700)
assert.equal(t9.valid, true, "T9a: valid ₹700")
assert.equal(t9.amountInr, 700, "T9b: exact INR")
assert.equal(t9.paise, 70000, "T9c: exact paise")

console.log("ALL 9 DISPATCH & REFUND TEST CASES PASSED")
