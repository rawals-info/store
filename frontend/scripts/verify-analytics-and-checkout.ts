import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import {
  resolveTrackingCurrency,
  buildGa4PurchasePayload,
} from "../src/lib/analytics/google-analytics"

// 1. Currency resolution & uppercase normalization
assert.equal(resolveTrackingCurrency("usd", "/us"), "USD")
assert.equal(resolveTrackingCurrency("inr", "/in"), "INR")
assert.equal(resolveTrackingCurrency(undefined, "/us/products"), "USD")
assert.equal(resolveTrackingCurrency(undefined, "/ca/checkout"), "USD")
assert.equal(resolveTrackingCurrency(undefined, "/in/products"), "INR")

// 2. GA4 purchase payload schema
const purchasePayload = buildGa4PurchasePayload({
  transaction_id: "#115350",
  value: 80.41,
  currency: "usd",
  shipping: 58,
  coupon: "SWEET20",
  items: [
    {
      item_id: "var_123",
      item_name: "Special Agra Dalmoth",
      quantity: 1,
      price: 22.41,
    },
  ],
})
assert.equal(purchasePayload.transaction_id, "#115350")
assert.equal(purchasePayload.currency, "USD")
assert.equal(purchasePayload.value, 80.41)
assert.equal(purchasePayload.items.length, 1)
assert.equal(purchasePayload.items[0].item_id, "var_123")

// 3. Checkout UX & Funnel source checks
const checkoutSrc = fs.readFileSync(
  path.resolve(__dirname, "../src/modules/checkout/components/unified-checkout-form/index.tsx"),
  "utf8"
)
assert.ok(checkoutSrc.includes("postalCodeInputRef"), "Checkout form must attach ref to ZIP input")
assert.ok(checkoutSrc.includes("onInput="), "Checkout form must handle browser autofill onInput")
assert.ok(checkoutSrc.includes("focusPostalCodeField"), "Section 3 must scroll/focus ZIP input on click")
assert.ok(checkoutSrc.includes("trackAddShippingInfo"), "Checkout must fire add_shipping_info")
assert.ok(checkoutSrc.includes("trackAddPaymentInfo"), "Checkout must fire add_payment_info")
assert.ok(checkoutSrc.includes("getGaClientId"), "Checkout must pass ga_client_id for server purchase sync")

// 4. Backend server-side GA4 purchase check
const orderPlacedSrc = fs.readFileSync(
  path.resolve(__dirname, "../../backend/src/subscribers/order-placed.ts"),
  "utf8"
)
assert.ok(orderPlacedSrc.includes("sendGa4ServerPurchase"), "order.placed must send server-side GA4 purchase")
assert.ok(orderPlacedSrc.includes("buildServerGa4PurchasePayload"), "order.placed must build valid GA4 MP payload")

// 5. Diaspora cities & regional city routing checks
const citiesSrc = fs.readFileSync(path.resolve(__dirname, "../src/lib/seo/cities.ts"), "utf8")
const sitemapSrc = fs.readFileSync(path.resolve(__dirname, "../next-sitemap.js"), "utf8")
const cityPageSrc = fs.readFileSync(
  path.resolve(__dirname, "../src/app/[countryCode]/(main)/city/[citySlug]/page.tsx"),
  "utf8"
)
for (const slug of ["dallas", "houston", "chicago", "brampton", "vancouver", "birmingham", "leicester", "riyadh", "manama", "melbourne", "auckland", "kuala-lumpur"]) {
  assert.ok(citiesSrc.includes(`slug: "${slug}"`), `cities.ts must include diaspora city ${slug}`)
  assert.ok(sitemapSrc.includes(`'${slug}':`), `next-sitemap.js must map diaspora city ${slug}`)
}
assert.ok(cityPageSrc.includes("redirect(`/in/city/${citySlug}`)"), "city page must redirect Indian cities off international storefronts")

console.log("✅ All checkout UX, B2C analytics & diaspora SEO verification checks passed!")
