import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { ICartModuleService } from "@medusajs/framework/types"
import { refreshPaymentCollectionForCartWorkflow } from "@medusajs/core-flows"
import {
  appendAuditLog,
  evaluateCodRisk,
  getCheckoutSettings,
} from "../../../../../util/checkout-settings"
import { computeCheckoutPricing } from "../../../../../util/checkout-pricing"
import { getWhatsAppConfig, normalizeIndianPhone } from "../../../../../util/whatsapp"

const SYSTEM_FEE_TYPES = ["cod_fee", "transit_protection"]
const PREPAID_DISCOUNT_CODE = "PREPAID5"
const ROUND_OFF_CODE = "ROUND_OFF"
const MANAGED_ADJ_CODES = [PREPAID_DISCOUNT_CODE, ROUND_OFF_CODE]

function toNumber(val: any): number {
  if (val == null) return 0
  if (typeof val === "number") return val
  if (typeof val === "string") return parseFloat(val) || 0
  if (typeof val?.toNumber === "function") return val.toNumber()
  if (val?.value !== undefined) return Number(val.value) || 0
  return Number(val) || 0
}

/**
 * POST /store/carts/:id/checkout-options
 * Atomically syncs 3-tier payment mode (prepaid | partial_50 | full_cod) and
 * 2% Transit Damage & Freshness Guarantee on the cart.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id: cartId } = req.params
  const { payment_mode = "prepaid", transit_protection = false } = (req.body || {}) as {
    payment_mode?: "prepaid" | "partial_50" | "full_cod"
    transit_protection?: boolean
  }

  if (!["prepaid", "partial_50", "full_cod"].includes(payment_mode)) {
    return res.status(400).json({ error: "Invalid payment_mode" })
  }

  try {
    const cartService = req.scope.resolve<ICartModuleService>(Modules.CART)
    const query = req.scope.resolve("query")
    const settings = await getCheckoutSettings(req.scope)

    // Enforce Admin Console Payment Toggles
    if (payment_mode === "full_cod" && !settings.full_cod_enabled) {
      return res.status(403).json({ error: "100% Cash on Delivery is currently disabled by the store." })
    }
    if (payment_mode === "partial_50" && !settings.partial_cod_enabled) {
      return res.status(403).json({ error: "50% Partial COD is currently disabled by the store." })
    }

    // Ensure pp_taj-cod_taj-cod is linked to this cart's region if needed
    const cart: any = await cartService.retrieveCart(cartId, {
      relations: ["items", "items.adjustments", "shipping_methods", "shipping_address"],
    })

    if (!cart) {
      return res.status(404).json({ error: "Cart not found" })
    }

    // Evaluate COD Fraud / RTO Risk Score
    const risk = await evaluateCodRisk(req.scope, {
      phone: cart.shipping_address?.phone,
      email: cart.email,
      address: cart.shipping_address?.address_1,
      pin: cart.shipping_address?.postal_code,
      orderTotal: toNumber(cart.total),
    })

    if (payment_mode === "full_cod" && getWhatsAppConfig().codOtpEnabled) {
      const phoneNorm = normalizeIndianPhone(cart.shipping_address?.phone)
      if (!phoneNorm || cart.metadata?.whatsapp_verified_phone !== phoneNorm.phone10) {
        return res.status(403).json({
          error: "Please verify your mobile number via WhatsApp OTP to use 100% Cash on Delivery.",
          require_whatsapp_otp: true,
        })
      }
    }

    if (payment_mode === "full_cod" && !risk.allowFullCod) {
      await appendAuditLog(req.scope, {
        category: "cod_risk",
        action: "Blocked High-Risk Full COD Attempt",
        status: "warning",
        detail: `Cart ${cartId} (${cart.shipping_address?.phone || cart.email || "unknown"}): ${risk.reasons.join("; ")}`,
      })
      return res.status(403).json({
        error: "Full Cash on Delivery is unavailable for this account/address. Please use 50% Advance or 100% Online Prepaid.",
        risk,
      })
    }

    // 1. Remove any existing system fee line items OR fee shipping methods (cod_fee / transit_protection)
    const systemItems = (cart.items || []).filter((item: any) =>
      SYSTEM_FEE_TYPES.includes(item?.metadata?.type)
    )
    if (systemItems.length > 0) {
      await cartService.deleteLineItems(systemItems.map((i: any) => i.id))
    }

    const systemShippingMethods = (cart.shipping_methods || []).filter((sm: any) =>
      SYSTEM_FEE_TYPES.includes(sm?.data?.type)
    )
    if (systemShippingMethods.length > 0) {
      await cartService.deleteShippingMethods(systemShippingMethods.map((sm: any) => sm.id))
    }

    // 2. Remove any previous PREPAID5 / ROUND_OFF adjustments
    const productItems = (cart.items || []).filter(
      (item: any) => !SYSTEM_FEE_TYPES.includes(item?.metadata?.type)
    )
    const oldManagedAdjIds: string[] = []
    for (const item of productItems) {
      for (const adj of item.adjustments || []) {
        if (MANAGED_ADJ_CODES.includes(adj.code)) {
          oldManagedAdjIds.push(adj.id)
        }
      }
    }
    if (oldManagedAdjIds.length > 0) {
      await cartService.deleteLineItemAdjustments(oldManagedAdjIds)
    }

    // 3. Calculate net product subtotal after existing coupon discounts (excluding PREPAID5 / ROUND_OFF)
    const itemNets: { id: string; net: number }[] = []
    for (const item of productItems) {
      const lineGross = toNumber(item.unit_price) * Number(item.quantity || 1)
      const existingCouponDisc = (item.adjustments || [])
        .filter((a: any) => !MANAGED_ADJ_CODES.includes(a.code))
        .reduce((sum: number, a: any) => sum + toNumber(a.amount), 0)
      const lineNet = Math.max(0, lineGross - existingCouponDisc)
      itemNets.push({ id: item.id, net: lineNet })
    }

    // 4. Compute Prepaid discount, Indian-tax nearest-rupee round-off (INR only), and net-payable free shipping
    const isIntlCurrency = String(cart.currency_code || "inr").toLowerCase() !== "inr"
    const FREE_SHIPPING_THRESHOLD = Number(process.env.FREE_SHIPPING_THRESHOLD || 500)
    const STANDARD_SHIPPING_FEE = Number(process.env.STANDARD_SHIPPING_FEE || 59)
    const pricing = computeCheckoutPricing({
      itemNets,
      paymentMode: payment_mode,
      prepaidDiscountPercent: Number(settings.prepaid_discount_percent || 0),
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      standardShippingFee: STANDARD_SHIPPING_FEE,
      currencyCode: cart.currency_code,
    })

    const netProductTotal = pricing.netPayableItems
    const prepaidDiscount = pricing.prepaidDiscount

    const adjustments: any[] = [
      ...pricing.prepaidAdjustments.map((adj) => ({
        item_id: adj.item_id,
        code: PREPAID_DISCOUNT_CODE,
        description: `${settings.prepaid_discount_percent}% Extra Prepaid Online Discount`,
        amount: adj.amount,
      })),
      ...pricing.roundOffAdjustments.map((adj) => ({
        item_id: adj.item_id,
        code: ROUND_OFF_CODE,
        description: "Invoice Round Off",
        amount: adj.amount,
      })),
    ]
    if (adjustments.length > 0) {
      await cartService.addLineItemAdjustments(adjustments)
    }

    // 4b. Sync Free Shipping (>= ₹500 net payable after discounts) on delivery shipping methods (India INR only)
    const deliveryMethods = (cart.shipping_methods || []).filter(
      (sm: any) =>
        !SYSTEM_FEE_TYPES.includes(sm?.data?.type) &&
        toNumber(sm.amount) !== pricing.targetShippingAmount
    )
    if (!isIntlCurrency && deliveryMethods.length > 0) {
      await cartService.updateShippingMethods(
        deliveryMethods.map((dm: any) => ({ id: dm.id, amount: pricing.targetShippingAmount }))
      )
    }

    // 5. Add Full COD fee or Transit Protection as Medusa Shipping Methods (never fake items!)
    const primaryShippingOptionId =
      (cart.shipping_methods || []).find((sm: any) => !SYSTEM_FEE_TYPES.includes(sm?.data?.type))
        ?.shipping_option_id || undefined

    const shippingFeesToAdd: any[] = []
    let codFee = 0
    let protectionFee = 0

    if (payment_mode === "full_cod" && Number(settings.cod_fee_amount) > 0) {
      codFee = Math.round(Number(settings.cod_fee_amount))
      shippingFeesToAdd.push({
        cart_id: cartId,
        name: "COD Handling & Verification Fee",
        amount: codFee,
        is_tax_inclusive: true,
        shipping_option_id: primaryShippingOptionId,
        data: { type: "cod_fee" },
      })
    }

    const protPct = Math.max(0, Number(settings.transit_protection_percent || 0)) / 100
    if (transit_protection && settings.transit_protection_enabled && netProductTotal > 0 && protPct > 0) {
      protectionFee = isIntlCurrency
        ? Math.max(1, Number((netProductTotal * protPct).toFixed(2)))
        : Math.max(10, Math.round(netProductTotal * protPct))
      shippingFeesToAdd.push({
        cart_id: cartId,
        name: `Transit Damage & Protection Guarantee (${settings.transit_protection_percent}%)`,
        amount: protectionFee,
        is_tax_inclusive: true,
        shipping_option_id: primaryShippingOptionId,
        data: { type: "transit_protection" },
      })
    }

    if (shippingFeesToAdd.length > 0) {
      await cartService.addShippingMethods(shippingFeesToAdd)
    }

    // 6. Retrieve updated cart totals via Query to compute exact payment split
    const { data: [updatedCart] } = await query.graph({
      entity: "cart",
      filters: { id: cartId },
      fields: [
        "id",
        "total",
        "subtotal",
        "item_subtotal",
        "discount_total",
        "shipping_total",
        "shipping_subtotal",
        "metadata",
        "region_id",
        "currency_code",
        "items.*",
        "items.adjustments.*",
        "shipping_methods.*",
        "promotions.*",
      ],
    })

    const finalTotal = toNumber((updatedCart as any)?.total)
    const totalPaise = Math.round(finalTotal * 100)
    const advancePaise =
      payment_mode === "prepaid"
        ? totalPaise
        : payment_mode === "partial_50"
        ? Math.max(100, Math.floor(totalPaise / 2))
        : 0
    const codPaise = Math.max(0, totalPaise - advancePaise)
    const advancePaid = advancePaise / 100
    const codBalanceDue = codPaise / 100

    // 7. Save payment split & protection metadata (transfers automatically to Order!)
    await cartService.updateCarts(cartId, {
      metadata: {
        ...(cart.metadata || {}),
        payment_split_mode: payment_mode,
        transit_protection: Boolean(transit_protection),
        protection_fee: protectionFee,
        cod_fee: codFee,
        prepaid_discount: prepaidDiscount,
        advance_paid: advancePaid,
        cod_balance_due: codBalanceDue,
        cod_risk_level: risk.riskLevel,
        cod_risk_reasons: risk.reasons,
      },
    })

    // 8. Refresh PaymentCollection so amount matches cart.total and stale sessions are cleared
    try {
      await refreshPaymentCollectionForCartWorkflow(req.scope).run({
        input: { cart_id: cartId },
      })
    } catch (refreshErr) {
      console.warn("[checkout-options] refreshPaymentCollection warning:", refreshErr)
    }

    // Ensure region has pp_taj-cod_taj-cod enabled in DB if not already
    if (updatedCart?.region_id) {
      try {
        const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
        await pg.raw(
          `INSERT INTO region_payment_provider (region_id, payment_provider_id)
           VALUES (?, 'pp_taj-cod_taj-cod')
           ON CONFLICT DO NOTHING`,
          [updatedCart.region_id]
        )
      } catch {
        // ignore if already linked or table differs
      }
    }

    const { data: [finalCart] } = await query.graph({
      entity: "cart",
      filters: { id: cartId },
      fields: [
        "id",
        "total",
        "subtotal",
        "item_subtotal",
        "discount_total",
        "shipping_total",
        "metadata",
        "items.*",
        "items.adjustments.*",
        "shipping_methods.*",
      ],
    })

    return res.status(200).json({
      cart: finalCart,
      summary: {
        payment_mode,
        transit_protection: Boolean(transit_protection),
        prepaid_discount: prepaidDiscount,
        cod_fee: codFee,
        protection_fee: protectionFee,
        final_total: finalTotal,
        advance_paid: advancePaid,
        cod_balance_due: codBalanceDue,
        cod_risk_level: risk.riskLevel,
        cod_risk_reasons: risk.reasons,
      },
    })
  } catch (err: any) {
    console.error("[checkout-options] Error:", err)
    return res.status(500).json({ error: err.message || "Failed to update checkout options" })
  }
}
