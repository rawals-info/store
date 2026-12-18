import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getCheckoutSettings } from "../../../../util/checkout-settings"
import {
  computeCartWeightBreakdown,
  findIneligibleInternationalItems,
  isInternationalRegion,
} from "../../../../util/international-eligibility"
import { calculateInternationalShippingQuote, getLiveUsdInrRate } from "../../../../util/international-shipping"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body || {}) as {
    cart_id?: string
    country_code?: string
    postal_code?: string
    shipping_tier?: "standard" | "express"
  }

  const cartId = String(body.cart_id || "").trim()
  if (!cartId) {
    return res.status(400).json({ error: "cart_id is required" })
  }

  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: carts } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "currency_code",
        "subtotal",
        "shipping_address.country_code",
        "shipping_address.postal_code",
        "items.id",
        "items.title",
        "items.variant_title",
        "items.quantity",
        "items.metadata",
        "items.variant.title",
        "items.variant.weight",
        "items.variant.metadata",
        "items.variant.product.metadata",
      ],
      filters: { id: cartId },
    })

    const cart = carts?.[0]
    if (!cart) {
      return res.status(404).json({ error: "Cart not found" })
    }

    const countryCode = String(
      body.country_code || cart.shipping_address?.country_code || "us"
    )
      .trim()
      .toLowerCase()
    const postalCode = String(body.postal_code || cart.shipping_address?.postal_code || "").trim()

    if (!isInternationalRegion(countryCode, cart.currency_code)) {
      return res.status(400).json({ error: "International quote is only for non-India deliveries." })
    }

    const settings = await getCheckoutSettings(req.scope)
    if (!settings.intl_enabled) {
      return res.status(403).json({ error: "International shipping is currently paused." })
    }

    const ineligibleItems = findIneligibleInternationalItems(cart.items)
    const weights = computeCartWeightBreakdown(
      cart.items,
      settings.intl_tare_weight_grams
    )

    const liveUsdInrRate = await getLiveUsdInrRate(req.scope, settings)
    const quote = await calculateInternationalShippingQuote({
      countryCode,
      postalCode,
      totalWeightGrams: weights.chargeable_weight_grams,
      subtotalUsd: Number(cart.subtotal || 0),
      markupPercent: settings.intl_shipping_markup_percent,
      freeShippingThresholdUsd: settings.intl_free_shipping_threshold_usd,
      usdInrRate: liveUsdInrRate,
      shippingTier: body.shipping_tier === "express" ? "express" : "standard",
    })

    return res.status(200).json({
      eligible: ineligibleItems.length === 0,
      ineligible_items: ineligibleItems,
      net_weight_grams: weights.net_weight_grams,
      packaging_weight_grams: weights.packaging_weight_grams,
      packed_weight_grams: weights.packed_weight_grams,
      chargeable_weight_grams: weights.chargeable_weight_grams,
      total_weight_grams: weights.packed_weight_grams,
      ...quote,
    })
  } catch (err: any) {
    console.error("[IntlShippingQuote] Error:", err)
    return res.status(500).json({ error: err?.message || "Failed to calculate international shipping" })
  }
}
