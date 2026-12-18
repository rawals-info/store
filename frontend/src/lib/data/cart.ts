"use server"

import { sdk } from "@lib/config"
import medusaError from "@lib/util/medusa-error"
import { HttpTypes } from "@medusajs/types"
import { CART_FIELDS } from "@lib/constants/api-fields"
import { scheduleRevalidate } from "@lib/utils/revalidate"
import { scheduleRevalidates } from "@lib/utils/revalidate"
import { redirect } from "next/navigation"
import { ExtendedStoreCartLineItem } from "../../types/cart"
import {
  getAuthHeaders,
  getCacheOptions,
  getCacheTag,
  getCartId,
  removeCartId,
  setCartId,
  getDismissedPromo,
  setDismissedPromo,
  clearDismissedPromo,
} from "./cookies"
import { getRegion } from "./regions"
import { retryWithBackoff } from "@lib/utils/retry"
import { withTimeout } from "@lib/utils/retry"
import { randomUUID } from "crypto"
import { getActivePromotion } from "@lib/data/promotions"
import { isIntlCountry, isIntlEligibleProduct } from "@lib/constants/region-copy"
import { cookies as nextCookies } from "next/headers"

function getEffectivePromoThreshold(currencyCode?: string | null, inrThreshold = 500) {
  const isIntl = String(currencyCode || "inr").trim().toLowerCase() !== "inr"
  const threshold = isIntl ? Math.max(1, Math.floor(inrThreshold / 100)) : inrThreshold
  return { isIntl, threshold }
}

/**
 * Synchronizes cart promotion state with the dynamic minimum order threshold.
 * - If items subtotal >= threshold: attaches active promo code unless dismissed.
 * - If items subtotal < threshold: strictly detaches promo codes so discounts are never applied to small orders.
 */
export async function syncCartPromotionWithThreshold(
  cart: HttpTypes.StoreCart,
  headers?: Record<string, string>
): Promise<HttpTypes.StoreCart> {
  if (!cart || !cart.id) return cart
  try {
    const activePromo = await getActivePromotion().catch(() => null)
    const hasPromotions = Boolean(cart.promotions && cart.promotions.length > 0)
    const authHeaders = headers || (await getAuthHeaders())

    if (!activePromo || !activePromo.code) {
      if (hasPromotions) {
        const updateRes = await retryWithBackoff(() =>
          sdk.store.cart.update(
            cart.id,
            { promo_codes: [] },
            { fields: CART_FIELDS.FULL },
            { ...authHeaders, "Idempotency-Key": randomUUID() }
          )
        ).catch(() => null)
        return updateRes?.cart || cart
      }
      return cart
    }

    const { isIntl, threshold } = getEffectivePromoThreshold(
      cart.currency_code,
      activePromo.minOrderThreshold ?? 500
    )
    const sym = isIntl ? "US$" : "₹"
    const itemsSubtotal = Number(
      cart.item_subtotal ??
      (cart.items?.reduce((sum: number, i: any) => sum + (Number(i.unit_price || 0) * (Number(i.quantity) || 1)), 0) ?? 0)
    )
    const dismissedCode = await getDismissedPromo().catch(() => undefined)

    // 1. Ineligible (< threshold) but promotions are present -> REMOVE PROMOTIONS
    if (itemsSubtotal < threshold && hasPromotions) {
      console.log(`[syncCartPromotionWithThreshold] itemsSubtotal ${sym}${itemsSubtotal} < threshold ${sym}${threshold}. Removing promo_codes: []`)
      const updateRes = await retryWithBackoff(() =>
        sdk.store.cart.update(
          cart.id,
          { promo_codes: [] },
          { fields: CART_FIELDS.FULL },
          { ...authHeaders, "Idempotency-Key": randomUUID() }
        )
      ).catch(() => null)
      return updateRes?.cart || cart
    }

    // 2. Eligible (>= threshold) and no promotions present -> ATTACH PROMOTION
    if (
      itemsSubtotal >= threshold &&
      !hasPromotions &&
      activePromo.code.toUpperCase() !== dismissedCode?.toUpperCase()
    ) {
      console.log(`[syncCartPromotionWithThreshold] itemsSubtotal ${sym}${itemsSubtotal} >= threshold ${sym}${threshold}. Attaching promo_code: ${activePromo.code}`)
      const promoRes = await retryWithBackoff(() =>
        sdk.store.cart.update(
          cart.id,
          { promo_codes: [activePromo.code] },
          { fields: CART_FIELDS.FULL },
          { ...authHeaders, "Idempotency-Key": randomUUID() }
        )
      ).catch(() => null)
      return promoRes?.cart || cart
    }

    return cart
  } catch (err) {
    console.warn("[syncCartPromotionWithThreshold] Error:", err)
    return cart
  }
}

export async function syncCartToCountryRegion(
  cart: HttpTypes.StoreCart,
  countryCode?: string | null,
  headers?: Record<string, string>
): Promise<{ cart: HttpTypes.StoreCart; removedIneligible: string[] }> {
  if (!cart || !cart.id || !countryCode) {
    return { cart, removedIneligible: [] }
  }
  const cleanCc = String(countryCode).trim().toLowerCase()
  const region = await getRegion(cleanCc).catch(() => null)
  if (!region) {
    return { cart, removedIneligible: [] }
  }

  const targetIsIntl = isIntlCountry(cleanCc)
  const cartIsIntl = String(cart.currency_code || "inr").trim().toLowerCase() !== "inr"
  if (cart.region_id === region.id && targetIsIntl === cartIsIntl) {
    return { cart, removedIneligible: [] }
  }

  const authHeaders = headers || (await getAuthHeaders())
  const removedIneligible: string[] = []

  // When moving from India (INR) to Global (USD), remove India-only perishables first
  // so Medusa does not reject the region switch due to missing USD prices.
  if (targetIsIntl && Array.isArray(cart.items) && cart.items.length > 0) {
    for (const item of cart.items) {
      const metaType = (item as any)?.metadata?.type
      const isFee = metaType === "cod_fee" || metaType === "transit_protection"
      if (isFee || !isIntlEligibleProduct(item)) {
        try {
          await retryWithBackoff(() =>
            sdk.store.cart.deleteLineItem(cart.id, item.id, authHeaders)
          )
          if (!isFee) {
            removedIneligible.push(String(item.product_title || item.title || "Item"))
          }
        } catch (err) {
          console.warn("[syncCartToCountryRegion] Failed to remove ineligible item:", item.id, err)
        }
      }
    }
  }

  try {
    const updateRes = await retryWithBackoff(() =>
      sdk.store.cart.update(
        cart.id,
        { region_id: region.id },
        { fields: CART_FIELDS.FULL },
        { ...authHeaders, "Idempotency-Key": randomUUID() }
      )
    )
    let syncedCart = updateRes?.cart || cart
    syncedCart = await syncCartPromotionWithThreshold(syncedCart, authHeaders)
    return { cart: syncedCart, removedIneligible }
  } catch (err) {
    console.warn("[syncCartToCountryRegion] Region sync failed:", err)
    return { cart, removedIneligible }
  }
}

/**
 * Retrieves a cart by its ID. If no ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to retrieve.
 * @param fields - optional - Specific fields to retrieve (defaults to FULL)
 * @returns The cart object if found, or null if not found.
 */
export async function retrieveCart(
  cartId?: string,
  fields: string = CART_FIELDS.FULL,
  options?: { fresh?: boolean; countryCode?: string }
) {
  const id = cartId || (await getCartId())

  if (!id) {
    return null
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  // ✅ FIX: Always use revalidate: 0 for cart to prevent stale data
  // Cart mutations (add/update/delete) need immediate reflection
  const next = { 
    revalidate: 0, 
    tags: ["cart", `cart-${id}`] 
  }

  return await sdk.client
    .fetch<HttpTypes.StoreCartResponse>(`/store/carts/${id}`, {
      method: "GET",
      query: {
        fields, // Use optimized fields based on context
      },
      headers,
      next,
      cache: "no-store", // ✅ FIX: Always disable cache for cart
    })
    .then(async ({ cart }) => {
      // Mark cart items and variants to help identify them in price calculations
      if (cart && cart.items) {
        cart.items = cart.items.map(item => {
          if (item.variant) {
            // Use type assertion to avoid TypeScript errors
            (item.variant as any).in_cart = true;
          }
          return item;
        });

        // Synchronize cart region with active URL countryCode if mismatched
        if (options?.countryCode) {
          const synced = await syncCartToCountryRegion(cart, options.countryCode, headers)
          cart = synced.cart
        }

        // Synchronize cart promotion state with dynamic minimum order threshold
        cart = await syncCartPromotionWithThreshold(cart, headers)
      }
      return cart;
    })
    .catch(() => null)
}

/**
 * Retrieve cart with minimal fields for cart count/badge
 */
export async function retrieveCartCount(cartId?: string) {
  return retrieveCart(cartId, CART_FIELDS.COUNT)
}

/**
 * Retrieve cart with essential fields for cart dropdown
 */
export async function retrieveCartDropdown(cartId?: string) {
  return retrieveCart(cartId, CART_FIELDS.DROPDOWN)
}

/**
 * Retrieve cart with full fields for cart page and checkout
 */
export async function retrieveCartFull(cartId?: string) {
  return retrieveCart(cartId, CART_FIELDS.FULL)
}

export async function getOrSetCart(countryCode: string) {
  // Fetch region and existing cart concurrently since they are independent
  const [region, existingCart] = await Promise.all([
    getRegion(countryCode),
    retrieveCart(undefined, CART_FIELDS.FULL, { countryCode }),
  ])

  if (!region) {
    console.error(`Region not found for country code: ${countryCode}`)
    return null
  }

  let cart = existingCart

  const headers = {
    ...(await getAuthHeaders()),
  }

  // Build parameters for cart creation: always include region, optionally sales_channel_id
  const createParams: Record<string, any> = { region_id: region.id }

  if (!cart) {
    try {
      const cartResp = await sdk.store.cart.create(
        createParams,
        {},
        headers
      )
      cart = cartResp.cart

      await setCartId(cart.id)

      // Revalidation is handled by mutation routes or server actions to avoid
      // calling `revalidateTag` during a server render.
    } catch (error) {
      console.error("Error creating cart:", error)
      return null
    }
  }

  if (cart && cart?.region_id !== region.id) {
    const synced = await syncCartToCountryRegion(cart, countryCode, headers)
    cart = synced.cart
  }

  return cart
}

export async function updateCart(data: HttpTypes.StoreUpdateCart) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found, please create one before updating")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.cart
    .update(cartId, data, {}, headers)
    .then(async ({ cart }) => {
      const [cartCacheTag, fulfillmentCacheTag] = await Promise.all([
        getCacheTag("carts"),
        getCacheTag("fulfillment"),
      ])

      scheduleRevalidates([cartCacheTag, fulfillmentCacheTag])
       
      return cart
    })
    .catch(medusaError)
}



export async function addToCart({
  variantId,
  quantity,
  countryCode,
}: {
  variantId: string
  quantity: number
  countryCode: string
}) {
  if (!variantId) {
    return { success: false, error: "Missing variant ID" }
  }

  const [cartId, headers] = await Promise.all([
    getCartId(),
    getAuthHeaders(),
  ])

  // Fast path: Cart already exists in cookies → add item directly
  if (cartId) {
    try {
      const result = await sdk.store.cart.createLineItem(
        cartId,
        {
          variant_id: variantId,
          quantity,
        },
        {},
        headers
      )

      let finalCart = result.cart
      finalCart = await syncCartPromotionWithThreshold(finalCart, headers)

      const cartCacheTag = await getCacheTag("carts")
      scheduleRevalidates([
        cartCacheTag,
        "cart",
        `cart-${cartId}`,
      ])
      
      return { success: true, cart: finalCart }
    } catch (err) {
      console.warn(`[addToCart] Existing cart ${cartId} invalid or completed, creating fresh cart:`, err)
      // Fall through to cart creation
    }
  }

  // Slow path: First item or stale cart → create new cart and add item
  try {
    const region = await getRegion(countryCode)
    if (!region) {
      return { success: false, error: "Region not found" }
    }

    const { cart: newCart } = await sdk.store.cart.create(
      { region_id: region.id },
      {},
      headers
    )

    await setCartId(newCart.id)

    const lineItemRes = await sdk.store.cart.createLineItem(
      newCart.id,
      {
        variant_id: variantId,
        quantity,
      },
      {},
      headers
    )

    let finalCart = lineItemRes.cart
    finalCart = await syncCartPromotionWithThreshold(finalCart, headers)

    const cartCacheTag = await getCacheTag("carts")
    scheduleRevalidates([
      cartCacheTag,
      "cart",
      `cart-${newCart.id}`,
    ])
    
    return { success: true, cart: finalCart }
  } catch (error) {
    console.error("[addToCart] Error creating cart and line item:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to add item to cart",
    }
  }
}

// New function to support batch operations
export async function batchAddToCart({
  items,
  countryCode,
}: {
  items: Array<{ variantId: string; quantity: number }>
  countryCode: string
}) {
  if (!items?.length) {
    return { success: false, error: "No items provided" }
  }

  const cart = await getOrSetCart(countryCode)

  if (!cart) {
    return { success: false, error: "Failed to retrieve or create cart" }
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  try {
    // We could implement this with a batch endpoint if available
    // For now, we'll use Promise.all to add items in parallel
    const results = await Promise.all(
      items.map(({ variantId, quantity }) =>
        retryWithBackoff(() =>
          sdk.store.cart.createLineItem(
            cart.id,
            {
              variant_id: variantId,
              quantity,
            },
            {},
            { ...headers, "Idempotency-Key": randomUUID() }
          )
        ).catch(error => ({ error }))
      )
    )
    
    // Check for any errors
    const errors = results.filter(result => 'error' in result)
    if (errors.length) {
      // Some items failed to add
      return { 
        success: false, 
        error: "Some items could not be added to cart", 
        partialSuccess: errors.length < items.length 
      }
    }
    
    // Get the last successful result that contains the cart
    const lastValidResult = results[results.length - 1] as HttpTypes.StoreCartResponse
    
    // Revalidate cache only once for all additions
    const cartCacheTag = await getCacheTag("carts")
    scheduleRevalidates([
      cartCacheTag,
      "cart",
      `cart-${cart.id}`,
    ])
    
    return { success: true, cart: lastValidResult.cart }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Unknown error" }
  }
}

export async function updateLineItem({
  lineId,
  quantity,
}: {
  lineId: string
  quantity: number
}) {
  // ✅ Validate inputs
  if (!lineId) {
    throw new Error("Missing lineItem ID when updating line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when updating line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  try {
    console.log(`[Cart] Updating line item ${lineId} to quantity ${quantity}`)
    
    // ✅ FIX: Properly await the entire operation
    const result = await retryWithBackoff(() => 
      sdk.store.cart.updateLineItem(cartId, lineId, { quantity }, {}, { 
        ...headers, 
        "Idempotency-Key": randomUUID() 
      })
    )
    
    console.log(`[Cart] Successfully updated line item ${lineId}`)
    
    // Invalidate caches after successful update
    const [cartCacheTag, fulfillmentCacheTag] = await Promise.all([
      getCacheTag("carts"),
      getCacheTag("fulfillment")
    ])
    scheduleRevalidates([cartCacheTag, fulfillmentCacheTag])
    
    let updatedCart = result?.cart || (await retrieveCart(cartId, CART_FIELDS.FULL, { fresh: true }))
    if (updatedCart) {
      updatedCart = await syncCartPromotionWithThreshold(updatedCart, headers)
    }
    return { success: true, cart: updatedCart }
  } catch (error) {
    console.error(`[Cart] Failed to update line item ${lineId}:`, error)
    throw medusaError(error)
  }
}

export async function deleteLineItem(lineId: string) {
  // Validate inputs
  if (!lineId) {
    throw new Error("Missing lineItem ID when deleting line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when deleting line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  try {
    console.log(`[Cart] Attempting to delete line item ${lineId} from cart ${cartId}`)
    
    const result = await retryWithBackoff(() =>
      sdk.store.cart.deleteLineItem(cartId, lineId, { 
        ...headers, 
        "Idempotency-Key": randomUUID() 
      })
    )
    
    console.log(`[Cart] Successfully deleted line item ${lineId}`)
    
    // Invalidate caches after successful deletion
    const [cartCacheTag, fulfillmentCacheTag] = await Promise.all([
      getCacheTag("carts"),
      getCacheTag("fulfillment")
    ])
    scheduleRevalidates([cartCacheTag, fulfillmentCacheTag])
    
    let updatedCart = (result as any)?.parent || (result as any)?.cart || (await retrieveCart(cartId, CART_FIELDS.FULL, { fresh: true }))
    if (updatedCart) {
      updatedCart = await syncCartPromotionWithThreshold(updatedCart, headers)
    }
    return { success: true, cart: updatedCart }
  } catch (error) {
    console.error(`[Cart] Failed to delete line item ${lineId}:`, error)
    throw medusaError(error)
  }
}

export async function setShippingMethod({
  cartId,
  shippingMethodId,
}: {
  cartId: string
  shippingMethodId: string
}) {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return retryWithBackoff(() =>
    sdk.store.cart
      .addShippingMethod(
        cartId, 
        { option_id: shippingMethodId }, 
        {}, 
        { ...headers, "Idempotency-Key": randomUUID() }
      )
  )
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      scheduleRevalidates([cartCacheTag])
    })
    .catch(medusaError)
}

export async function initiatePaymentSession(
  cart: HttpTypes.StoreCart,
  data: HttpTypes.StoreInitializePaymentSession
) {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return retryWithBackoff(() =>
    sdk.store.payment
      .initiatePaymentSession(
        cart, 
        data, 
        {}, 
        { ...headers, "Idempotency-Key": randomUUID() }
      )
  )
    .then(async (resp) => {
      const cartCacheTag = await getCacheTag("carts")
      scheduleRevalidates([cartCacheTag])
      return resp
    })
    .catch(medusaError)
}

export async function applyPromotions(codes: string[]) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  // If applying codes, verify cart items subtotal meets threshold
  if (codes && codes.length > 0) {
    const currentCart = await retrieveCart(cartId, CART_FIELDS.FULL)
    if (currentCart) {
      const itemsSubtotal = Number(currentCart.item_subtotal ?? (currentCart.subtotal ?? 0))
      const activePromo = await getActivePromotion().catch(() => null)
      const { isIntl, threshold } = getEffectivePromoThreshold(
        currentCart.currency_code,
        activePromo?.minOrderThreshold ?? 500
      )
      if (itemsSubtotal < threshold) {
        const remaining = Math.max(0, threshold - Math.round(itemsSubtotal))
        const sym = isIntl ? "US$" : "₹"
        throw new Error(`Minimum items total of ${sym}${threshold} required. Add ${sym}${remaining} more to unlock!`)
      }
    }
  }

  return retryWithBackoff(() =>
    sdk.store.cart
      .update(
        cartId, 
        { promo_codes: codes }, 
        {}, 
        { ...headers, "Idempotency-Key": randomUUID() }
      )
  )
    .then(async () => {
      const [cartCacheTag, fulfillmentCacheTag] = await Promise.all([
        getCacheTag("carts"),
        getCacheTag("fulfillment")
      ])
      scheduleRevalidates([
        cartCacheTag,
        fulfillmentCacheTag,
        "cart",
        `cart-${cartId}`,
      ], 0)
    })
    .catch(medusaError)
}

export async function applyGiftCard(code: string) {
  //   const cartId = getCartId()
  //   if (!cartId) return "No cartId cookie found"
  //   try {
  //     await updateCart(cartId, { gift_cards: [{ code }] }).then(() => {
  //       revalidateTag("cart")
  //     })
  //   } catch (error: any) {
  //     throw error
  //   }
}

export async function removeDiscount(code: string) {
  // const cartId = getCartId()
  // if (!cartId) return "No cartId cookie found"
  // try {
  //   await deleteDiscount(cartId, code)
  //   revalidateTag("cart")
  // } catch (error: any) {
  //   throw error
  // }
}

export async function removeGiftCard(
  codeToRemove: string,
  giftCards: any[]
  // giftCards: GiftCard[]
) {
  //   const cartId = getCartId()
  //   if (!cartId) return "No cartId cookie found"
  //   try {
  //     await updateCart(cartId, {
  //       gift_cards: [...giftCards]
  //         .filter((gc) => gc.code !== codeToRemove)
  //         .map((gc) => ({ code: gc.code })),
  //     }).then(() => {
  //       revalidateTag("cart")
  //     })
  //   } catch (error: any) {
  //     throw error
  //   }
}

export async function submitPromotionForm(
  currentState: unknown,
  formData: FormData
) {
  const rawCode = formData.get("code") as string | null
  const code = rawCode?.trim().toUpperCase()
  if (!code) {
    return "Please enter a promotion code."
  }
  try {
    const cart = await retrieveCart(undefined, CART_FIELDS.FULL, { fresh: true })
    if (!cart) {
      return "No active cart found."
    }

    const itemsSubtotal = Number(cart.item_subtotal ?? (cart.subtotal ?? 0))
    const activePromo = await getActivePromotion().catch(() => null)
    const { isIntl, threshold } = getEffectivePromoThreshold(
      cart.currency_code,
      activePromo?.minOrderThreshold ?? 500
    )

    if (itemsSubtotal < threshold) {
      const remaining = Math.max(0, threshold - Math.round(itemsSubtotal))
      const sym = isIntl ? "US$" : "₹"
      return `Code ${code} requires a minimum order value of ${sym}${threshold}. Add ${sym}${remaining} more to your box to unlock!`
    }

    await clearDismissedPromo()
    await applyPromotions([code])
    // Fetch updated cart fresh to confirm promotion actually applied
    const updatedCart = await retrieveCart(undefined, CART_FIELDS.FULL, { fresh: true })
    const applied = updatedCart?.promotions?.some((p) => p.code?.toUpperCase() === code)
    if (!applied) {
      return "Invalid or ineligible promotion code."
    }
  } catch (e: any) {
    return e.message
  }
}

export async function removePromotion(codeToRemove: string) {
  await setDismissedPromo(codeToRemove)
  const cart = await retrieveCart(undefined, CART_FIELDS.FULL, { fresh: true })
  const remaining = (cart?.promotions || [])
    .filter((p) => p.code && p.code.toUpperCase() !== codeToRemove.toUpperCase())
    .map((p) => p.code!)

  await applyPromotions(remaining)
}

/**
 * Places an order for a cart. If no cart ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to place an order for.
 * @returns The cart object if the order was successful, or null if not.
 */
export async function placeOrder(cartId?: string) {
  const id = cartId || (await getCartId())

  if (!id) {
    throw new Error("No existing cart found when placing an order")
  }

  // Start pre-fetching order cache invalidation to save time later
  const orderCacheTagPromise = getCacheTag("orders")
  const customCartCacheTagPromise = getCacheTag("cart")

  const headers = {
    ...(await getAuthHeaders()),
  }

  try {
    // Set a timeout to prevent hanging on slow connections
    const cartRes = await Promise.race([
      retryWithBackoff(() =>
        sdk.store.cart.complete(id, {}, { ...headers, "Idempotency-Key": randomUUID() })
      ),
      new Promise((_, reject) => {
        setTimeout(() => {
          reject(
            new Error(
              "Order placement timed out (took longer than 5 minutes). Your payment might still be processing—please check your email for a confirmation or contact support."
            )
          )
        }, 300000) // 5 minutes
      })
    ]) as any;

    // We can now use the pre-fetched cache tags
    const [orderCacheTag, customCartCacheTag] = await Promise.all([
      orderCacheTagPromise,
      customCartCacheTagPromise
    ]);

    // Revalidate caches in a single batched call
    scheduleRevalidates([
      "cart",
      `cart-${id}`,
      customCartCacheTag,
      orderCacheTag,
    ].filter(Boolean))

    if (cartRes?.type === "order") {
      const countryCode =
        cartRes.order.shipping_address?.country_code?.toLowerCase()

      // Clear cart before redirect to prevent unnecessary redirects
      await removeCartId()

      // Revalidate related data
      scheduleRevalidate("products") // Potentially update inventory
      
      redirect(`/${countryCode}/order/${cartRes?.order.id}/confirmed`)
    }

    return cartRes.cart
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT") || error?.message === "NEXT_REDIRECT") {
      throw error
    }
    console.error("Error placing order:", error)
    // Revalidate cart to ensure UI is consistent
    const customCartCacheTag = await customCartCacheTagPromise
    scheduleRevalidates([
      "cart",
      `cart-${id}`,
      customCartCacheTag,
    ].filter(Boolean))
    throw error
  }
}

/**
 * Updates the countrycode param and revalidates the regions cache
 * @param regionId
 * @param countryCode
 */
export async function updateRegion(countryCode: string, currentPath: string) {
  const cartId = await getCartId()
  const region = await getRegion(countryCode)

  if (!region) {
    throw new Error(`Region not found for country code: ${countryCode}`)
  }

  try {
    if (cartId) {
      const existingCart = await retrieveCart(cartId, CART_FIELDS.FULL, { fresh: true }).catch(() => null)
      if (existingCart) {
        const { removedIneligible } = await syncCartToCountryRegion(existingCart, countryCode)
        if (removedIneligible.length > 0) {
          const cookieStore = await nextCookies()
          cookieStore.set("taj_removed_intl_items", JSON.stringify(removedIneligible), {
            maxAge: 30,
            path: "/",
            httpOnly: false,
            sameSite: "lax",
          })
        }
        const cartCacheTag = await getCacheTag("carts")
        scheduleRevalidates([
          cartCacheTag,
          "cart",
          `cart-${cartId}`,
        ])
      }
    }

    const [regionCacheTag, productsCacheTag] = await Promise.all([
      getCacheTag("regions"),
      getCacheTag("products")
    ])
    scheduleRevalidates([regionCacheTag, productsCacheTag])
  } catch (error) {
    console.error("Error in updateRegion:", error)
    throw error
  }

  const cleanPath = currentPath.startsWith('/') ? currentPath.substring(1) : currentPath
  redirect(`/${countryCode}${cleanPath ? `/${cleanPath}` : ""}`)
}

export async function listCartOptions() {
  const cartId = await getCartId()
  const headers = {
    ...(await getAuthHeaders()),
  }
  const next = {
    ...(await getCacheOptions("shippingOptions")),
  }

  return await sdk.client.fetch<{
    shipping_options: HttpTypes.StoreCartShippingOption[]
  }>("/store/shipping-options", {
    query: { cart_id: cartId },
    next,
    headers,
    cache: "force-cache",
  })
}

export async function updateCheckoutOptions({
  cartId,
  paymentMode,
  transitProtection,
}: {
  cartId: string
  paymentMode: "prepaid" | "partial_50" | "full_cod"
  transitProtection: boolean
}) {
  const headers = {
    ...(await getAuthHeaders()),
  }

  try {
    const baseUrl = (
      process.env.MEDUSA_BACKEND_URL ||
      process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
      "http://localhost:9000"
    ).replace(/\/+$/, "")
    const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
    const resp = await fetch(`${baseUrl}/store/carts/${cartId}/checkout-options`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(pubKey ? { "x-publishable-api-key": pubKey } : {}),
        ...headers,
      },
      body: JSON.stringify({
        payment_mode: paymentMode,
        transit_protection: transitProtection,
      }),
      cache: "no-store",
    })
    const data = await resp.json().catch(() => ({}))
    if (!resp.ok) {
      const msg = data?.error || data?.message || "Unable to apply selected payment option."
      return {
        cart: null as any,
        summary: null as any,
        error: String(msg),
        status: resp.status,
        require_whatsapp_otp: Boolean(data?.require_whatsapp_otp),
      }
    }

    const cartCacheTag = await getCacheTag("carts")
    scheduleRevalidates([cartCacheTag])
    return {
      cart: data.cart as HttpTypes.StoreCart,
      summary: data.summary,
      error: null as string | null,
      status: 200,
      require_whatsapp_otp: false,
    }
  } catch (err: any) {
    return {
      cart: null as any,
      summary: null as any,
      error: String(err?.message || "Unable to apply selected payment option."),
      status: 500,
      require_whatsapp_otp: false,
    }
  }
}

export async function getCheckoutSettings() {
  const defaults = {
    prepaid_enabled: true,
    prepaid_discount_percent: 5,
    partial_cod_enabled: true,
    full_cod_enabled: true,
    cod_fee_amount: 99,
    transit_protection_enabled: true,
    transit_protection_percent: 2,
    announcement_enabled: true,
    announcement_text:
      "NEW: 50% Advance + Cash on Delivery Available · Pay 100% Online for Extra 5% OFF!",
  }
  try {
    const res = await sdk.client.fetch<typeof defaults>("/store/checkout-settings", {
      method: "GET",
      cache: "no-store",
    })
    return { ...defaults, ...(res || {}) }
  } catch {
    return defaults
  }
}
