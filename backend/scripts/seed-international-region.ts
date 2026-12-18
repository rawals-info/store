/**
 * Idempotent seed script to create the "Global (USD)" Medusa region
 * covering all major international destination countries with Razorpay Prepaid only.
 *
 * Run with: npx medusa exec ./scripts/seed-international-region.ts
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createServiceZonesWorkflow, createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"

const INTERNATIONAL_COUNTRIES = [
  "us", "gb", "ca", "au", "sg", "ae", "de", "fr", "nl", "nz",
  "sa", "qa", "kw", "om", "bh", "my", "jp", "kr", "ch", "se",
  "no", "dk", "fi", "ie", "it", "es", "pt", "be", "at", "pl",
  "za", "ke", "mu", "np", "lk", "bd", "th", "id", "ph", "vn",
  "hk", "tw", "il", "tr", "br", "mx", "ar", "cl", "co", "pe",
]

export default async function seedInternationalRegion({ container }: ExecArgs) {
  // 1. Ensure USD is enabled in Store supported_currencies so Medusa Admin allows editing USD prices
  const storeModule = container.resolve(Modules.STORE) as any
  const stores = await storeModule.listStores({}, { relations: ["supported_currencies"] })
  const store = stores?.[0]
  if (store) {
    const existingCurrencies = (store.supported_currencies || []).map((c: any) => ({
      currency_code: String(c.currency_code).toLowerCase(),
      is_default: Boolean(c.is_default),
    }))
    const hasUsd = existingCurrencies.some((c: any) => c.currency_code === "usd")
    if (!hasUsd) {
      await storeModule.updateStores(store.id, {
        supported_currencies: [
          ...existingCurrencies,
          { currency_code: "usd", is_default: false },
        ],
      })
      console.log(`[SeedIntlRegion] Added "usd" to store (${store.id}) supported_currencies.`)
    } else {
      console.log(`[SeedIntlRegion] Store (${store.id}) already supports "usd".`)
    }
  }

  // 2. Ensure "Global (USD)" region exists
  const regionModule = container.resolve(Modules.REGION) as any
  const existing = await regionModule.listRegions({ name: "Global (USD)" })

  let intlRegion = existing?.[0]
  if (intlRegion) {
    console.log(`[SeedIntlRegion] "Global (USD)" already exists (${intlRegion.id}).`)
  } else {
    intlRegion = await regionModule.createRegions({
      name: "Global (USD)",
      currency_code: "usd",
      countries: INTERNATIONAL_COUNTRIES,
      automatic_taxes: false,
      metadata: {
        international: true,
        payment_providers: ["pp_razorpay_razorpay"],
      },
    })
    console.log(`[SeedIntlRegion] Created "Global (USD)" (${intlRegion.id}) with ${INTERNATIONAL_COUNTRIES.length} countries.`)
  }

  // 3. Ensure a Service Zone + "International Air Express" Shipping Option exist for the 50 countries
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const { data: existingOptions } = await query.graph({
    entity: "shipping_option",
    fields: ["id", "name", "service_zone.id", "service_zone.name"],
    filters: { name: "International Air Express" },
  })

  if (existingOptions && existingOptions.length > 0) {
    console.log(`[SeedIntlRegion] Shipping option "International Air Express" already exists (${existingOptions[0].id}).`)
    return
  }

  const { data: fulfillmentSets } = await query.graph({
    entity: "fulfillment_set",
    fields: ["id", "name"],
  })
  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id", "name"],
  })

  const fsId = fulfillmentSets?.[0]?.id
  const spId = shippingProfiles?.[0]?.id
  if (!fsId || !spId) {
    console.warn("[SeedIntlRegion] Missing fulfillment_set or shipping_profile; skipping shipping option creation.")
    return
  }

  const { result: createdZones } = await createServiceZonesWorkflow(container).run({
    input: {
      data: [
        {
          fulfillment_set_id: fsId,
          name: "Global International",
          geo_zones: INTERNATIONAL_COUNTRIES.map((country_code) => ({
            type: "country" as const,
            country_code,
          })),
        },
      ],
    },
  })

  const zoneId = createdZones?.[0]?.id
  if (!zoneId) {
    console.warn("[SeedIntlRegion] Failed to create Global International service zone.")
    return
  }

  const { result: createdOpts } = await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: "International Air Express",
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: zoneId,
        shipping_profile_id: spId,
        type: {
          label: "International Priority Air Express",
          description: "Vacuum-sealed 5–8 business day international air delivery",
          code: "intl-air-express",
        },
        prices: [
          {
            currency_code: "usd",
            amount: 38.99,
          },
          ...(intlRegion?.id ? [{ region_id: intlRegion.id, amount: 38.99 }] : []),
        ],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
    ],
  })

  console.log(`[SeedIntlRegion] Created "International Air Express" shipping option (${createdOpts?.[0]?.id}) in zone ${zoneId}.`)
}
