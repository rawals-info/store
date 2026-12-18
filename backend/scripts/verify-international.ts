import assert from "node:assert/strict"
import {
  computeCartWeightBreakdown,
  computeCartWeightGrams,
  findIneligibleInternationalItems,
  isInternationalRegion,
  isProductInternationalEligible,
  parseWeightGramsFromTitle,
  resolveItemWeightGrams,
} from "../src/util/international-eligibility"
import {
  calculateInternationalShippingQuote,
  computeMarkedUpRate,
  getFallbackIntlRateInr,
} from "../src/util/international-shipping"

async function main() {
  // I1: Region detection
  assert.equal(isInternationalRegion("in", "inr"), false, "I1a: India INR is domestic")
  assert.equal(isInternationalRegion("us", "usd"), true, "I1b: US USD is international")
  assert.equal(isInternationalRegion("sg", "usd"), true, "I1c: SG USD is international")
  assert.equal(isInternationalRegion("in", "usd"), true, "I1d: USD currency is international")

  // I2: Fail-closed perishable eligibility
  assert.equal(isProductInternationalEligible({ title: "Paan Petha" }), false, "I2a: unmarked defaults false")
  assert.equal(
    isProductInternationalEligible({ title: "Paan Petha", metadata: { international_eligible: "false" } }),
    false,
    "I2b: explicit false blocked"
  )
  assert.equal(
    isProductInternationalEligible({ title: "White Petha", metadata: { international_eligible: true } }),
    true,
    "I2c: boolean true allowed"
  )
  assert.equal(
    isProductInternationalEligible({
      title: "White Petha",
      variant: { product: { metadata: { international_eligible: "true" } } },
    }),
    true,
    "I2d: nested variant.product.metadata 'true' allowed"
  )

  // I3: Cart ineligible filter (ignores fee items)
  const blocked = findIneligibleInternationalItems([
    { id: "li_1", title: "White Petha", variant: { product: { metadata: { international_eligible: true } } } },
    { id: "li_2", title: "Paan Petha", variant: { product: { metadata: { international_eligible: false } } } },
    { id: "li_3", title: "Transit Protection", metadata: { type: "transit_protection" } },
  ])
  assert.equal(blocked.length, 1, "I3a: 1 blocked item")
  assert.equal(blocked[0].id, "li_2", "I3b: Paan Petha blocked")

  // I4: Weight resolution, title parsing, scaled packaging & 500g slab rounding
  assert.equal(resolveItemWeightGrams({}), 500, "I4a: missing weight defaults to 500g")
  assert.equal(resolveItemWeightGrams({ variant: { weight: 0 } }), 500, "I4b: zero weight defaults to 500g")
  assert.equal(resolveItemWeightGrams({ variant: { weight: 800 } }), 800, "I4c: 800g weight read")
  assert.equal(parseWeightGramsFromTitle("Taj Famous White Petha 400g"), 400, "I4d: parse 400g from title")
  assert.equal(parseWeightGramsFromTitle("Special Agra Dalmoth 1kg"), 1000, "I4e: parse 1kg from title")
  assert.equal(parseWeightGramsFromTitle("1.5 kg Gift Box"), 1500, "I4f: parse 1.5 kg from title")

  // Plan Case 1: 400g White Petha -> net=400, packaging=200, packed=600, chargeable=1000
  const case400g = computeCartWeightBreakdown(
    [{ quantity: 1, variant_title: "400g", variant: { weight: null } }],
    250
  )
  assert.equal(case400g.net_weight_grams, 400, "I4g: 400g net")
  assert.equal(case400g.packaging_weight_grams, 200, "I4h: 200g export box")
  assert.equal(case400g.packed_weight_grams, 600, "I4i: 600g packed")
  assert.equal(case400g.chargeable_weight_grams, 1000, "I4j: 1000g (1.0 kg slab)")

  // Plan Case 2: 1kg Masala Peanuts (variant_title fallback when variant.weight is null)
  const case1kg = computeCartWeightBreakdown(
    [{ quantity: 1, variant_title: "Masala Peanuts 1kg", variant: { weight: null } }],
    250
  )
  assert.equal(case1kg.net_weight_grams, 1000, "I4k: 1000g net")
  assert.equal(case1kg.packaging_weight_grams, 250, "I4l: 250g export box")
  assert.equal(case1kg.packed_weight_grams, 1250, "I4m: 1250g packed")
  assert.equal(case1kg.chargeable_weight_grams, 1500, "I4n: 1500g (1.5 kg slab)")

  // Plan Case 3: 2 x 800g Kesar Petha -> net=1600, packaging=400, packed=2000, chargeable=2000
  const case2x800g = computeCartWeightBreakdown(
    [
      { quantity: 2, variant: { weight: 800 } },
      { quantity: 1, metadata: { type: "cod_fee" } },
    ],
    250
  )
  assert.equal(case2x800g.net_weight_grams, 1600, "I4o: 1600g net")
  assert.equal(case2x800g.packaging_weight_grams, 400, "I4p: 400g scaled export box")
  assert.equal(case2x800g.packed_weight_grams, 2000, "I4q: 2000g packed")
  assert.equal(case2x800g.chargeable_weight_grams, 2000, "I4r: 2000g (2.0 kg slab)")
  assert.equal(
    computeCartWeightGrams([{ quantity: 2, variant: { weight: 800 } }], 250),
    2000,
    "I4s: computeCartWeightGrams returns packed weight"
  )

  // I5: Hidden +20% markup & USD conversion
  const rateRes = computeMarkedUpRate(2500, 20, 85)
  assert.equal(rateRes.markedUpInr, 3000, "I5a: 2500 + 20% = 3000 INR")
  assert.equal(rateRes.shippingUsd, 35.29, "I5b: 3000 / 85 = 35.29 USD (exact cents)")

  // I6: Deterministic regional fallback slabs
  const sgRate = getFallbackIntlRateInr("SG", 2000)
  const gbRate = getFallbackIntlRateInr("GB", 2000)
  const usRate = getFallbackIntlRateInr("US", 2000)
  assert.ok(sgRate < gbRate && gbRate < usRate, "I6: regional slab ordering SG < GB < US")

  // I7: Free shipping threshold ($499+)
  const freeQuote = await calculateInternationalShippingQuote({
    countryCode: "US",
    postalCode: "10001",
    totalWeightGrams: 2000,
    subtotalUsd: 520,
    markupPercent: 20,
    freeShippingThresholdUsd: 499,
    usdInrRate: 85,
  })
  assert.equal(freeQuote.free_shipping_applied, true, "I7a: free shipping unlocked at $520 >= $499")
  assert.equal(freeQuote.shipping_usd, 0, "I7b: $0 shipping")
  assert.equal(freeQuote.source, "free_threshold", "I7c: source free_threshold")

  // I8: Monotonically increasing whole-dollar USD quotes by weight slab (600g < 1250g < 2500g)
  const q600 = await calculateInternationalShippingQuote({
    countryCode: "US",
    postalCode: "10001",
    totalWeightGrams: 1000, // 600g packed -> 1000g slab
    subtotalUsd: 25,
    markupPercent: 20,
    freeShippingThresholdUsd: 99,
    usdInrRate: 85,
  })
  const q1250 = await calculateInternationalShippingQuote({
    countryCode: "US",
    postalCode: "10001",
    totalWeightGrams: 1500, // 1250g packed -> 1500g slab
    subtotalUsd: 25,
    markupPercent: 20,
    freeShippingThresholdUsd: 99,
    usdInrRate: 85,
  })
  const q2500 = await calculateInternationalShippingQuote({
    countryCode: "US",
    postalCode: "10001",
    totalWeightGrams: 2500,
    subtotalUsd: 25,
    markupPercent: 20,
    freeShippingThresholdUsd: 99,
    usdInrRate: 85,
  })
  assert.ok(
    q600.shipping_usd < q1250.shipping_usd && q1250.shipping_usd < q2500.shipping_usd,
    `I8a: monotonic USD quotes (${q600.shipping_usd} < ${q1250.shipping_usd} < ${q2500.shipping_usd})`
  )
  assert.equal(Number(q600.shipping_usd.toFixed(2)), q600.shipping_usd, "I8b: 2-decimal USD shipping")
  assert.equal(Number(q1250.shipping_usd.toFixed(2)), q1250.shipping_usd, "I8c: 2-decimal USD shipping")
  assert.equal(Number(q2500.shipping_usd.toFixed(2)), q2500.shipping_usd, "I8d: 2-decimal USD shipping")

  const qSg = await calculateInternationalShippingQuote({
    countryCode: "SG",
    postalCode: "018956",
    totalWeightGrams: 1000,
    subtotalUsd: 25,
    markupPercent: 20,
    freeShippingThresholdUsd: 99,
    usdInrRate: 85,
  })
  assert.ok(qSg.shipping_usd < q600.shipping_usd, `I8e: SG ($${qSg.shipping_usd}) < US ($${q600.shipping_usd})`)

  console.log("ALL INTERNATIONAL EXPANSION TEST CASES PASSED")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
