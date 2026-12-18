/**
 * Idempotent script to apply USD prices and international_eligible metadata
 * from international_pricing.md across all products/variants.
 *
 * Run with: npx medusa exec ./scripts/apply-intl-pricing.ts
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const USD_PRICES_BY_VARIANT_ID: Record<string, number> = {
  // Taj Famous White Petha
  variant_01JZMJT51D58XWSXHDZ05XRJMW: 7.49,
  variant_01K4CNDEA3N0SX1A8R5VH6KRQ0: 13.49,
  // Chocolate Petha
  variant_01JZMJW0M5MNDV9VPA433XT8ZR: 9.99,
  variant_01K4CNQAP5VQCAVKVZN7MMH87H: 17.49,
  // Kesar Angoori Petha
  variant_01K21PYG32ENFRTZ8EE017DZ2A: 7.99,
  variant_01K4CPPHGC6X8C9Q98FSQQTMAM: 13.99,
  // Kesar Dry Petha
  variant_01K21QFNW54JFVH0SNX129HB14: 7.99,
  variant_01K4CQ95EPKZ402Y7MT0TF50S0: 13.99,
  // Lal Petha
  variant_01K21Q89RRTP8A0GFSKAM375S3: 7.99,
  variant_01K4CQ5MXK4KZG6KWK6YRWFMV1: 13.99,
  // Special Agra Dalmoth
  variant_01JZMK1QZSYRH4D3BFW34B30PH: 15.99,
  variant_01K4CP544P8PYCCZCNCGGVVBQM: 29.49,
  // Special Masala Peanuts
  variant_01JZMK5YE1YCW1S720MWFGPJ4X: 11.99,
  variant_01K4CPD6S4DK4T2A4WP22622EZ: 20.99,
  // test
  variant_01K786PVWSNDRKRE92R8BN14AW: 1.0,
}

const INDIA_ONLY_PRODUCT_TITLES = new Set([
  "paan petha",
  "agra petha & dalmoth tasting combo",
])

export default async function applyIntlPricing({ container }: ExecArgs) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const pricingModule = container.resolve(Modules.PRICING) as any
  const productModule = container.resolve(Modules.PRODUCT) as any
  const storeModule = container.resolve(Modules.STORE) as any

  const stores = await storeModule.listStores({}, { take: 1 })
  const store = stores?.[0]
  if (!process.env.FORCE_INTL_PRICING && store?.metadata?.intl_pricing_seeded_v1) {
    console.log(
      "[ApplyIntlPricing] Already applied (intl_pricing_seeded_v1=true). Skipping to preserve Admin edits."
    )
    return
  }

  const { data: products } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "metadata",
      "variants.id",
      "variants.title",
      "variants.price_set.id",
      "variants.price_set.prices.id",
      "variants.price_set.prices.currency_code",
      "variants.price_set.prices.amount",
    ],
  })

  let updatedPrices = 0
  let updatedProducts = 0

  for (const product of products || []) {
    const titleLower = String(product.title || "").trim().toLowerCase()
    const isIndiaOnly = INDIA_ONLY_PRODUCT_TITLES.has(titleLower)
    const nextEligible = !isIndiaOnly

    await productModule.updateProducts(product.id, {
      metadata: {
        ...(product.metadata || {}),
        international_eligible: nextEligible,
      },
    })
    updatedProducts++

    for (const variant of product.variants || []) {
      const targetUsd = USD_PRICES_BY_VARIANT_ID[variant.id]
      if (targetUsd === undefined) continue

      const priceSetId = variant.price_set?.id
      if (!priceSetId) {
        console.warn(`[ApplyIntlPricing] No price_set for variant ${variant.id} (${variant.title})`)
        continue
      }

      const existingPrices = (variant.price_set?.prices || []).map((p: any) => ({
        id: p.id,
        currency_code: p.currency_code,
        amount: p.amount,
      }))
      const existingUsd = existingPrices.find(
        (p: any) => String(p.currency_code).toLowerCase() === "usd"
      )

      if (existingUsd) {
        await pricingModule.updatePriceSets(priceSetId, {
          prices: existingPrices.map((p: any) =>
            p.id === existingUsd.id ? { ...p, amount: targetUsd } : p
          ),
        })
      } else {
        await pricingModule.addPrices({
          priceSetId,
          prices: [{ amount: targetUsd, currency_code: "usd" }],
        })
      }
      updatedPrices++
      console.log(`[ApplyIntlPricing] ${product.title} — ${variant.title}: $${targetUsd.toFixed(2)} USD`)
    }
  }

  if (store?.id) {
    await storeModule.updateStores(store.id, {
      metadata: {
        ...(store.metadata || {}),
        intl_pricing_seeded_v1: true,
      },
    })
  }

  console.log(
    `[ApplyIntlPricing] Done: updated ${updatedProducts} products (eligibility) and ${updatedPrices} variant USD prices.`
  )
}
