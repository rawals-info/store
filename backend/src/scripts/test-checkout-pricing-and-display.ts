import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { computeCheckoutPricing } from "../util/checkout-pricing"

/**
 * Multi-scenario test suite covering:
 * 1. Net-payable Free Shipping (>= ₹500 AFTER discounts) vs ₹59 shipping (< ₹500)
 * 2. Indian-tax nearest-rupee round-off (e.g. 529.99 - 20% - 5% = 402.992 -> ₹403)
 * 3. Prepaid, 50% Partial COD, and 100% Full COD + multi-item proportional distribution
 * 4. Order Confirmation Screen & Customer/Admin Email rendering checks
 */

const FREE_THRESHOLD = 500
const STD_SHIP = 59

// --- Scenario 1: ₹529.99 item + SWEET20 (20% off -> 423.992) + Prepaid (5% off -> 403) ---
// Net payable = ₹403 (< ₹500), so shipping MUST be ₹59 (total = ₹462)
const s1 = computeCheckoutPricing({
  itemNets: [{ id: "item_1", net: 423.992 }],
  paymentMode: "prepaid",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
})
assert.equal(s1.netPayableItems, 403, "423.992 * 0.95 = 402.7924 -> rounds to ₹403")
assert.equal(
  Number((s1.netProductTotal - s1.prepaidDiscount).toFixed(4)),
  403,
  "Prepaid discount must make item net an exact integer rupee (₹403)"
)
assert.equal(s1.targetShippingAmount, 59, "Net ₹403 < ₹500 -> MUST charge ₹59 shipping")
assert.equal(s1.netPayableItems + s1.targetShippingAmount, 462, "Grand total = ₹462")

// --- Scenario 2: ₹799 item + SWEET20 (20% off -> 639.20) + Prepaid (5% off -> 607) ---
// Net payable = ₹607 (>= ₹500), so shipping MUST be ₹0 (total = ₹607)
const s2 = computeCheckoutPricing({
  itemNets: [{ id: "item_1", net: 639.2 }],
  paymentMode: "prepaid",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
})
assert.equal(s2.netPayableItems, 607, "639.20 * 0.95 = 607.24 -> rounds to ₹607")
assert.equal(
  Number((s2.netProductTotal - s2.prepaidDiscount).toFixed(4)),
  607,
  "Net after PREPAID5 must equal ₹607 exactly"
)
assert.equal(s2.targetShippingAmount, 0, "Net ₹607 >= ₹500 -> Free Shipping (₹0)")

// --- Scenario 3: Multi-item cart + 50% Partial COD with fractional paise ---
// 423.992 + 120.50 = 544.492 -> roundOffDiscount = 0.492 -> netPayableItems = ₹544 (>= ₹500 -> ₹0 shipping)
const s3 = computeCheckoutPricing({
  itemNets: [
    { id: "item_1", net: 423.992 },
    { id: "item_2", net: 120.5 },
  ],
  paymentMode: "partial_50",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
})
assert.equal(s3.prepaidDiscount, 0, "Partial COD has no PREPAID5")
assert.equal(s3.netPayableItems, 544, "544.492 rounds down via ROUND_OFF to ₹544")
const roundOffSum = s3.roundOffAdjustments.reduce((s, a) => s + a.amount, 0)
assert.equal(
  Number((s3.netProductTotal - roundOffSum).toFixed(4)),
  544,
  "Multi-item ROUND_OFF adjustments must sum to exact fractional paise"
)
assert.equal(s3.targetShippingAmount, 0, "Net ₹544 >= ₹500 -> Free Shipping (₹0)")

// --- Scenario 4: Full COD with net < ₹500 (₹423.992 -> ₹423 + ₹59 shipping + ₹99 COD fee = ₹581) ---
const s4 = computeCheckoutPricing({
  itemNets: [{ id: "item_1", net: 423.992 }],
  paymentMode: "full_cod",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
})
assert.equal(s4.netPayableItems, 423)
assert.equal(s4.targetShippingAmount, 59, "Net ₹423 < ₹500 -> ₹59 shipping even on Full COD")

// --- Scenario 5: Borderline exact ₹500 net after discounts -> Free Shipping ---
const s5 = computeCheckoutPricing({
  itemNets: [{ id: "item_1", net: 526.32 }],
  paymentMode: "prepaid",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
})
assert.equal(s5.netPayableItems, 500, "526.32 * 0.95 = 500.004 -> ₹500")
assert.equal(s5.targetShippingAmount, 0, "Exact ₹500 net payable -> Free Shipping")

// --- Scenario 6: Verify Order Confirmation UI & Email templates handle ROUND_OFF, PREPAID5, Shipping & COD ---
const cartTotalsSrc = fs.readFileSync(
  path.resolve(__dirname, "../../../frontend/src/modules/common/components/cart-totals/index.tsx"),
  "utf8"
)
const custEmailSrc = fs.readFileSync(
  path.resolve(__dirname, "../subscribers/order-confirmation-email.ts"),
  "utf8"
)
const adminEmailSrc = fs.readFileSync(
  path.resolve(__dirname, "../subscribers/order-admin-notify.ts"),
  "utf8"
)

assert.equal(cartTotalsSrc.includes('code === "ROUND_OFF"'), true, "Order Confirmation UI must label ROUND_OFF cleanly")
assert.equal(cartTotalsSrc.includes('code === "PREPAID5"'), true, "Order Confirmation UI must label PREPAID5 cleanly")
assert.equal(custEmailSrc.includes('code === "ROUND_OFF"'), true, "Customer email must label ROUND_OFF cleanly")
assert.equal(custEmailSrc.includes('code === "PREPAID5"'), true, "Customer email must label PREPAID5 cleanly")
assert.equal(adminEmailSrc.includes("payment_split_mode"), true, "Admin email must display payment mode & COD balance")

// --- Scenario 7: USD preserves exact cents (no Indian-tax rupee rounding) ---
const sUsd = computeCheckoutPricing({
  itemNets: [{ id: "item_1", net: 23.59 }],
  paymentMode: "prepaid",
  prepaidDiscountPercent: 5,
  freeShippingThreshold: FREE_THRESHOLD,
  standardShippingFee: STD_SHIP,
  currencyCode: "usd",
})
assert.equal(sUsd.prepaidDiscount, 1.18, "5% of $23.59 = $1.18")
assert.equal(sUsd.roundOffDiscount, 0, "USD should not apply Indian ROUND_OFF")
assert.equal(sUsd.netPayableItems, 22.41, "$23.59 - $1.18 = $22.41")

console.log("✅ All 7 multi-scenario pricing, shipping, rounding, UI & email tests passed!")
