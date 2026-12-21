import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { ICartModuleService } from "@medusajs/framework/types"
import { refreshPaymentCollectionForCartWorkflow } from "@medusajs/medusa/core-flows"
import {
  computeCartWeightBreakdown,
  findIneligibleInternationalItems,
  isInternationalRegion,
} from "../../../../../util/international-eligibility"
import { calculateInternationalShippingQuote, getLiveUsdInrRate } from "../../../../../util/international-shipping"
import { getCheckoutSettings } from "../../../../../util/checkout-settings"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const cartId = req.params.id
  const body = (req.body || {}) as {
    country_code?: string
    postal_code?: string
    shipping_tier?: "standard" | "express"
    payment_mode?: string
    gift_message?: string
    hide_gift_prices?: boolean
    ga_client_id?: string
  }

  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: carts } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "currency_code",
        "subtotal",
        "metadata",
        "shipping_address.country_code",
        "shipping_address.postal_code",
        "shipping_methods.id",
        "shipping_methods.amount",
        "shipping_methods.data",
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
      body.country_code || cart.shipping_address?.country_code || "in"
    )
      .trim()
      .toLowerCase()
    const isIntl = isInternationalRegion(countryCode, cart.currency_code)

    if (isIntl) {
      const ineligible = findIneligibleInternationalItems(cart.items)
      if (ineligible.length > 0) {
        return res.status(400).json({
          code: "INELIGIBLE_INTL_ITEMS",
          error:
            "One or more items in your cart are fresh perishables that ship within India only.",
          ineligible_items: ineligible,
        })
      }

      const mode = String(body.payment_mode || "").toLowerCase()
      if (mode === "full_cod" || mode === "partial_50" || mode === "partial_cod" || mode.includes("cod")) {
        return res.status(400).json({
          code: "COD_NOT_ALLOWED_INTL",
          error: "Cash on Delivery is available within India only. International orders require 100% online payment.",
        })
      }

      // Sync delivery shipping method amount on cart with live carrier + markup quote
      const deliveryMethod = (cart.shipping_methods || []).find(
        (sm: any) => !["cod_fee", "transit_protection"].includes(sm?.data?.type)
      )
      const settings = await getCheckoutSettings(req.scope)
      const weights = computeCartWeightBreakdown(cart.items, settings.intl_tare_weight_grams)
      const resolvedPostal = String(body.postal_code || cart.shipping_address?.postal_code || "").trim()
      const liveUsdInrRate = await getLiveUsdInrRate(req.scope, settings)
      const quote = await calculateInternationalShippingQuote({
        countryCode,
        postalCode: resolvedPostal,
        totalWeightGrams: weights.chargeable_weight_grams,
        subtotalUsd: Number(cart.subtotal || 0),
        markupPercent: settings.intl_shipping_markup_percent,
        freeShippingThresholdUsd: settings.intl_free_shipping_threshold_usd,
        usdInrRate: liveUsdInrRate,
        shippingTier: body.shipping_tier === "express" ? "express" : "standard",
      })
      const targetAmount = quote.free_shipping_applied ? 0 : quote.shipping_usd

      if (deliveryMethod?.id && Number(deliveryMethod.amount || 0) !== targetAmount) {
        const cartService = req.scope.resolve<ICartModuleService>(Modules.CART)
        await cartService.updateShippingMethods([
          { id: deliveryMethod.id, amount: targetAmount },
        ])
        await refreshPaymentCollectionForCartWorkflow(req.scope)
          .run({ input: { cart_id: cart.id } })
          .catch(() => {})
      }

      const intlBreakdown = {
        origin_pin: "282001",
        destination_country: countryCode.toUpperCase(),
        destination_postal_code: resolvedPostal || null,
        net_weight_grams: weights.net_weight_grams,
        packaging_weight_grams: weights.packaging_weight_grams,
        packed_weight_grams: weights.packed_weight_grams,
        volumetric_weight_grams: weights.volumetric_weight_grams,
        chargeable_weight_grams: weights.chargeable_weight_grams,
        source: quote.source,
        shipping_tier: quote.selected_tier,
        courier_name: quote.courier_name,
        base_rate_inr: quote.base_rate_inr,
        markup_percent: settings.intl_shipping_markup_percent,
        marked_up_inr: quote.marked_up_inr,
        charged_usd: targetAmount,
        free_shipping_applied: quote.free_shipping_applied,
        calculated_at: new Date().toISOString(),
      }

      const cartService = req.scope.resolve<ICartModuleService>(Modules.CART)
      const nextMeta: Record<string, any> = {
        ...(cart.metadata || {}),
        intl_shipping_breakdown: intlBreakdown,
      }
      if (body.gift_message !== undefined || body.hide_gift_prices !== undefined) {
        const cleanGiftMsg = String(body.gift_message || "").trim().slice(0, 200)
        nextMeta.is_gift = Boolean(cleanGiftMsg || body.hide_gift_prices)
        nextMeta.gift_message = cleanGiftMsg || null
        nextMeta.hide_gift_prices = Boolean(body.hide_gift_prices)
      }
      if (body.ga_client_id) {
        nextMeta.ga_client_id = String(body.ga_client_id).slice(0, 64)
      }
      await cartService.updateCarts(cart.id, { metadata: nextMeta })
    } else if (body.gift_message !== undefined || body.hide_gift_prices !== undefined || body.ga_client_id) {
      // Persist Gift Mode & GA4 client_id metadata cleanly for domestic orders
      const cartService = req.scope.resolve<ICartModuleService>(Modules.CART)
      const cleanGiftMsg = String(body.gift_message || "").trim().slice(0, 200)
      await cartService.updateCarts(cart.id, {
        metadata: {
          ...(cart.metadata || {}),
          ...(body.gift_message !== undefined || body.hide_gift_prices !== undefined
            ? {
                is_gift: Boolean(cleanGiftMsg || body.hide_gift_prices),
                gift_message: cleanGiftMsg || null,
                hide_gift_prices: Boolean(body.hide_gift_prices),
              }
            : {}),
          ...(body.ga_client_id ? { ga_client_id: String(body.ga_client_id).slice(0, 64) } : {}),
        },
      })
    }

    return res.status(200).json({ ok: true, international: isIntl })
  } catch (err: any) {
    console.error("[ValidateInternationalCart] Error:", err)
    return res.status(500).json({ error: err?.message || "International cart validation failed" })
  }
}
