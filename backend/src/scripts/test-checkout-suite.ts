import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

// Load publishable key from frontend/.env or process.env
function getPublishableKey(): string {
  if (process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY) {
    return process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  }
  const envPath = path.resolve(__dirname, "../../../frontend/.env")
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8")
    const match = content.match(/^NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=(.+)$/m)
    if (match) return match[1].trim().replace(/^["']|["']$/g, "")
  }
  throw new Error("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY not found")
}

const BASE_URL = process.env.MEDUSA_BACKEND_URL || "http://localhost:9000"
const PUBLISHABLE_KEY = getPublishableKey()
const SHIPPING_OPTION_ID = "so_01JZJ95PQ7FHR31W6P3YRF9S5F"

async function api(method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = { raw: text }
  }
  return { status: res.status, ok: res.ok, data: json }
}

async function createTestCart(variantId: string) {
  const regRes = await api("GET", "/store/regions")
  assert.equal(regRes.ok, true, "GET /store/regions should succeed")
  const inRegion = regRes.data.regions.find((r: any) =>
    r.countries?.some((c: any) => c.iso_2 === "in")
  )
  assert.ok(inRegion, "India region (in) must exist")

  const cartRes = await api("POST", "/store/carts", { region_id: inRegion.id })
  assert.equal(cartRes.ok, true, `POST /store/carts failed: ${JSON.stringify(cartRes.data)}`)
  const cartId = cartRes.data.cart.id

  const itemRes = await api("POST", `/store/carts/${cartId}/line-items`, {
    variant_id: variantId,
    quantity: 1,
  })
  assert.equal(itemRes.ok, true, `Add line item failed: ${JSON.stringify(itemRes.data)}`)

  const addrRes = await api("POST", `/store/carts/${cartId}`, {
    email: "test-suite@tajpetha.in",
    promo_codes: ["SWEET20"],
    shipping_address: {
      first_name: "Test",
      last_name: "Customer",
      postal_code: "110001",
      phone: "9876543210",
      address_1: "MG Road Test House 12",
      city: "New Delhi",
      country_code: "in",
    },
  })
  assert.equal(addrRes.ok, true, `Update cart address/promo failed: ${JSON.stringify(addrRes.data)}`)

  const shipRes = await api("POST", `/store/carts/${cartId}/shipping-methods`, {
    option_id: SHIPPING_OPTION_ID,
  })
  assert.equal(shipRes.ok, true, `Add shipping method failed: ${JSON.stringify(shipRes.data)}`)

  return cartId
}

async function getOrCreatePaymentSession(cartId: string, providerId: string, data: Record<string, unknown>) {
  const pcRes = await api("POST", "/store/payment-collections", { cart_id: cartId })
  assert.equal(pcRes.ok, true, `POST /store/payment-collections failed: ${JSON.stringify(pcRes.data)}`)
  const pcId = pcRes.data.payment_collection.id

  const sessRes = await api("POST", `/store/payment-collections/${pcId}/payment-sessions`, {
    provider_id: providerId,
    data,
  })
  assert.equal(
    sessRes.ok,
    true,
    `POST payment-sessions (${providerId}) failed: ${JSON.stringify(sessRes.data)}`
  )
  return sessRes.data.payment_collection
}

async function main() {
  console.log(`Running Checkout & Paisa Integrity Suite against ${BASE_URL}...`)

  // Find a product variant >= ₹500 (prefer Taj Famous White Petha 800g)
  const prodRes = await api("GET", "/store/products?limit=20&fields=*variants,*variants.prices")
  assert.equal(prodRes.ok, true, "GET /store/products failed")
  let chosenVariantId: string | null = null
  let chosenTitle = ""
  for (const p of prodRes.data.products || []) {
    for (const v of p.variants || []) {
      const inrPrice = v.prices?.find((pr: any) => pr.currency_code === "inr")?.amount
      if (typeof inrPrice === "number" && inrPrice >= 500) {
        chosenVariantId = v.id
        chosenTitle = `${p.title} (${v.title}) @ ₹${inrPrice}`
        if (p.title.toLowerCase().includes("white petha")) break
      }
    }
    if (chosenVariantId && chosenTitle.toLowerCase().includes("white petha")) break
  }
  assert.ok(chosenVariantId, "Must find an INR variant priced >= ₹500")
  console.log(`Using variant: ${chosenTitle} [${chosenVariantId}]`)

  // =========================================================================
  // SCENARIO 1: Free Shipping Sync (>= ₹500 -> shipping_total === 0)
  // =========================================================================
  const cartId = await createTestCart(chosenVariantId)
  const co1 = await api("POST", `/store/carts/${cartId}/checkout-options`, {
    payment_mode: "prepaid",
    transit_protection: false,
  })
  assert.equal(co1.ok, true, `Scenario 1 checkout-options failed: ${JSON.stringify(co1.data)}`)
  assert.equal(
    Number(co1.data.cart.shipping_total),
    0,
    `Expected shipping_total === 0 for >= ₹500 cart, got ${co1.data.cart.shipping_total}`
  )
  console.log(`PASS [1/5] Free Shipping Sync: shipping_total = ₹${co1.data.cart.shipping_total}`)

  // =========================================================================
  // SCENARIO 2: Prepaid -5% + SWEET20 + Protection -> cart.total === payment_collection.amount
  // =========================================================================
  const co2 = await api("POST", `/store/carts/${cartId}/checkout-options`, {
    payment_mode: "prepaid",
    transit_protection: true,
  })
  assert.equal(co2.ok, true, `Scenario 2 checkout-options failed: ${JSON.stringify(co2.data)}`)
  const cartTotal2 = Number(co2.data.cart.total)
  const pc2 = await getOrCreatePaymentSession(cartId, "pp_razorpay_razorpay", { cart_id: cartId })
  assert.equal(
    Math.round(Number(pc2.amount) * 100),
    Math.round(cartTotal2 * 100),
    `Prepaid payment_collection.amount (${pc2.amount}) !== cart.total (${cartTotal2})`
  )
  const rzpSess2 = pc2.payment_sessions?.find((s: any) => s.provider_id === "pp_razorpay_razorpay")
  if (rzpSess2?.data?.amount) {
    assert.equal(
      Number(rzpSess2.data.amount),
      Math.round(cartTotal2 * 100),
      `Razorpay order amount (${rzpSess2.data.amount}) !== cartTotalPaise (${Math.round(cartTotal2 * 100)})`
    )
  }
  console.log(
    `PASS [2/5] Prepaid + Protection Sync: cart.total = ₹${cartTotal2}, payment_collection.amount = ₹${pc2.amount}`
  )

  // =========================================================================
  // SCENARIO 3: 50% Partial COD Exact Paise Split & Razorpay Order Amount
  // =========================================================================
  const co3 = await api("POST", `/store/carts/${cartId}/checkout-options`, {
    payment_mode: "partial_50",
    transit_protection: true,
  })
  assert.equal(co3.ok, true, `Scenario 3 checkout-options failed: ${JSON.stringify(co3.data)}`)
  const cartTotal3 = Number(co3.data.cart.total)
  const meta3 = co3.data.cart.metadata || {}
  const advPaise = Math.round(Number(meta3.advance_paid) * 100)
  const codPaise = Math.round(Number(meta3.cod_balance_due) * 100)
  const totalPaise3 = Math.round(cartTotal3 * 100)
  assert.equal(
    advPaise + codPaise,
    totalPaise3,
    `50% split mismatch: advance (${advPaise}) + cod (${codPaise}) !== total (${totalPaise3})`
  )

  const pc3 = await getOrCreatePaymentSession(cartId, "pp_taj-cod_taj-cod", {
    mode: "partial_50",
    cart_id: cartId,
  })
  const codSess3 = pc3.payment_sessions?.find((s: any) => s.provider_id === "pp_taj-cod_taj-cod")
  assert.ok(codSess3, "pp_taj-cod_taj-cod payment session must exist")
  assert.equal(
    Math.round(Number(codSess3.data.advance_amount) * 100),
    advPaise,
    `Session advance_amount (${codSess3.data.advance_amount}) !== advPaise (${advPaise})`
  )
  assert.equal(
    Math.round(Number(codSess3.data.cod_amount) * 100),
    codPaise,
    `Session cod_amount (${codSess3.data.cod_amount}) !== codPaise (${codPaise})`
  )
  if (codSess3.data.razorpayOrder?.amount) {
    assert.equal(
      Number(codSess3.data.razorpayOrder.amount),
      advPaise,
      `Razorpay partial order amount (${codSess3.data.razorpayOrder.amount}) !== advPaise (${advPaise})`
    )
  }
  console.log(
    `PASS [3/5] 50% Partial COD Split: total=₹${cartTotal3} (${totalPaise3}p) = advance ₹${meta3.advance_paid} (${advPaise}p) + COD ₹${meta3.cod_balance_due} (${codPaise}p)`
  )

  // =========================================================================
  // SCENARIO 4: Full COD (+₹99 fee) vs Blocked High-Risk Phone (403)
  // =========================================================================
  const co4 = await api("POST", `/store/carts/${cartId}/checkout-options`, {
    payment_mode: "full_cod",
    transit_protection: false,
  })
  assert.equal(co4.ok, true, `Scenario 4 full_cod failed: ${JSON.stringify(co4.data)}`)
  assert.equal(
    Number(co4.data.cart.metadata?.cod_fee),
    99,
    `Expected cod_fee === 99 for full_cod, got ${co4.data.cart.metadata?.cod_fee}`
  )

  // Test high-risk blocked phone on a fresh cart
  const blockedCartId = await createTestCart(chosenVariantId)
  await api("POST", `/store/carts/${blockedCartId}`, {
    shipping_address: {
      first_name: "Blocked",
      last_name: "User",
      postal_code: "110001",
      phone: "0000000000",
      address_1: "MG Road Test House 12",
      city: "New Delhi",
      country_code: "in",
    },
  })
  const coBlocked = await api("POST", `/store/carts/${blockedCartId}/checkout-options`, {
    payment_mode: "full_cod",
    transit_protection: false,
  })
  assert.equal(
    coBlocked.status,
    403,
    `Expected 403 for high-risk phone 0000000000, got ${coBlocked.status}`
  )
  console.log(`PASS [4/5] Full COD (+₹99 fee) & High-Risk Phone Block (403)`)

  // =========================================================================
  // SCENARIO 5: Delhivery cod_amount & total_amount exact .toFixed(2) paisa
  // =========================================================================
  const axios = require("axios") as typeof import("axios")
  const { createDelhiveryShipment } = require("../util/delhivery") as typeof import("../util/delhivery.js")
  const origPost = axios.post
  const origToken = process.env.DELHIVERY_API_TOKEN
  process.env.DELHIVERY_API_TOKEN = "test-dummy-token"
  let capturedBody = ""
  axios.post = (async (_url: string, data: any) => {
    capturedBody = String(data || "")
    return {
      data: {
        success: true,
        packages: [{ waybill: "WB123456789", status: "Success" }],
      },
    }
  }) as typeof axios.post

  try {
    const dlvRes = await createDelhiveryShipment({
      orderId: "order_TEST_1",
      orderDisplayId: 1001,
      customerName: "Test Customer",
      phone: "9876543210",
      address: "MG Road Test House 12",
      city: "New Delhi",
      state: "Delhi",
      pin: "110001",
      paymentMode: "COD",
      codAmount: 246.99,
      totalAmount: 492.99,
      productsDesc: "Taj Famous White Petha 800g",
      quantity: 1,
      weightGrams: 800,
      lengthCm: 20,
      breadthCm: 15,
      heightCm: 10,
    })
    assert.equal(dlvRes.waybill, "WB123456789", "Mocked Delhivery call should return waybill")
    const params = new URLSearchParams(capturedBody)
    const dataStr = params.get("data")
    assert.ok(dataStr, "Delhivery payload must include 'data' form param")
    const payload = JSON.parse(dataStr)
    const shipment = payload.shipments?.[0]
    assert.equal(
      shipment.cod_amount,
      "246.99",
      `Expected cod_amount === "246.99", got "${shipment.cod_amount}"`
    )
    assert.equal(
      shipment.total_amount,
      "492.99",
      `Expected total_amount === "492.99", got "${shipment.total_amount}"`
    )
    console.log(
      `PASS [5/5] Delhivery Exact Paisa Formatting: cod_amount="${shipment.cod_amount}", total_amount="${shipment.total_amount}"`
    )
  } finally {
    axios.post = origPost
    if (origToken === undefined) delete process.env.DELHIVERY_API_TOKEN
    else process.env.DELHIVERY_API_TOKEN = origToken
  }

  console.log("\nALL 5/5 CHECKOUT & PAISA INTEGRITY TESTS PASSED!")
}

main().catch((err) => {
  console.error("TEST SUITE FAILED:", err)
  process.exit(1)
})
