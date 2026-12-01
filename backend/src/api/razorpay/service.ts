import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/core-flows"
import crypto from "crypto"

const SYSTEM_FEE_TYPES = ["cod_fee", "transit_protection"]

async function ensureDeliveryShippingMethodForPaidCart(
  container: any,
  cartId: string
): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const { data: carts } = await query.graph({
    entity: "cart",
    filters: { id: cartId },
    fields: ["id", "items.id", "items.requires_shipping", "shipping_methods.id", "shipping_methods.data"],
  })
  const cart = carts?.[0]
  if (!cart) return

  const requiresShipping = (cart.items || []).some((i: any) => i.requires_shipping !== false)
  const hasDeliveryMethod = (cart.shipping_methods || []).some(
    (sm: any) => !SYSTEM_FEE_TYPES.includes(sm?.data?.type)
  )
  if (!requiresShipping || hasDeliveryMethod) return

  const pgConnection = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const optRes = await pgConnection.raw(
    `SELECT id, name FROM shipping_option
     WHERE deleted_at IS NULL AND LOWER(name) NOT LIKE '%pickup%'
     ORDER BY CASE WHEN LOWER(name) LIKE '%standard%' THEN 0 ELSE 1 END, created_at ASC
     LIMIT 1`
  )
  const option = optRes?.rows?.[0]
  if (!option) return

  const cartService = container.resolve(Modules.CART) as any
  await cartService.addShippingMethods([
    {
      cart_id: cartId,
      shipping_option_id: option.id,
      name: option.name,
      amount: 0,
      is_tax_inclusive: true,
      data: { auto_attached_by: "razorpay_recovery" },
    },
  ])
}

export interface CartLookupResult {
  cart_id: string
  completed_at: Date | null
  order_id: string | null
}

export async function lookupCartByRazorpayOrderId(
  container: any,
  razorpayOrderId: string
): Promise<CartLookupResult | null> {
  const pgConnection = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any

  const result = await pgConnection.raw(
    `SELECT c.id as cart_id, c.completed_at, oc.order_id
     FROM payment_session ps
     JOIN cart_payment_collection cpc ON cpc.payment_collection_id = ps.payment_collection_id
     JOIN cart c ON c.id = cpc.cart_id
     LEFT JOIN order_cart oc ON oc.cart_id = c.id AND oc.deleted_at IS NULL
     WHERE ps.data->'razorpayOrder'->>'id' = ?
     LIMIT 1`,
    [razorpayOrderId]
  )

  const row = result?.rows?.[0]
  if (!row) return null

  return {
    cart_id: row.cart_id,
    completed_at: row.completed_at,
    order_id: row.order_id,
  }
}

export async function completeCartForRazorpayOrder(
  container: any,
  razorpayOrderId: string
): Promise<{ order_id?: string; cart_id: string; already_completed: boolean }> {
  const cartInfo = await lookupCartByRazorpayOrderId(container, razorpayOrderId)
  if (!cartInfo) {
    throw new Error(`No cart found for Razorpay order ID ${razorpayOrderId}`)
  }

  if (cartInfo.completed_at && cartInfo.order_id) {
    return {
      cart_id: cartInfo.cart_id,
      order_id: cartInfo.order_id,
      already_completed: true,
    }
  }

  // Failsafe: if a paid cart somehow lacks a delivery shipping method, attach default before completion
  await ensureDeliveryShippingMethodForPaidCart(container, cartInfo.cart_id)

  // Complete cart into order
  const { errors, result } = await completeCartWorkflow(container).run({
    input: { id: cartInfo.cart_id },
    context: { transactionId: cartInfo.cart_id },
    throwOnError: false,
  })

  if (errors?.[0]) {
    // If an error occurred, check if it was completed concurrently by the browser callback
    const recheck = await lookupCartByRazorpayOrderId(container, razorpayOrderId)
    if (recheck?.completed_at && recheck?.order_id) {
      return {
        cart_id: recheck.cart_id,
        order_id: recheck.order_id,
        already_completed: true,
      }
    }
    throw errors[0].error
  }

  return {
    cart_id: cartInfo.cart_id,
    order_id: result.id,
    already_completed: false,
  }
}

export function verifyRazorpaySignature(
  rawBody: Buffer | string,
  signature: string,
  secret: string
): boolean {
  try {
    const payload = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8")
    const expected = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("hex")
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  } catch {
    return false
  }
}

