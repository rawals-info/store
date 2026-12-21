"use client"

import { useState, useEffect, useRef } from "react"
import ItemsPreviewTemplate from "@modules/cart/templates/preview"
import DiscountCode from "@modules/checkout/components/discount-code"
import CartTotals from "@modules/common/components/cart-totals"
import { ShieldCheck, Truck, Sparkles, Plus, Check } from "lucide-react"
import Image from "next/image"
import { addToCart } from "@lib/data/cart"
import { useParams } from "next/navigation"
import { usePromotion } from "@lib/context/promotion-context"
import { formatCurrencyAmount } from "@lib/util/money"
import { trackBeginCheckout } from "@lib/analytics/google-analytics"

const CheckoutSummary = ({ cart }: { cart: any }) => {
  const [currentCart, setCurrentCart] = useState<any>(cart)
  const countryCode = (useParams()?.countryCode as string) || "in"
  const [upsellSnacks, setUpsellSnacks] = useState<any[]>([])
  const [addingId, setAddingId] = useState<string | null>(null)
  const [addedIds, setAddedIds] = useState<string[]>([])
  const { threshold, intlThreshold, isThresholdMet, calculatePrice } = usePromotion()
  const checkoutTrackedRef = useRef(false)

  useEffect(() => {
    if (!cart?.id || checkoutTrackedRef.current) return
    checkoutTrackedRef.current = true
    const productItems = (cart.items || []).filter(
      (i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
    )
    if (productItems.length === 0) return
    trackBeginCheckout({
      cartId: cart.id,
      total: cart.total || 0,
      currency: String(cart.currency_code || "INR").toUpperCase(),
      coupon: cart.promotions?.[0]?.code || undefined,
      items: productItems.map((item: any) => ({
        id: item.id,
        title: item.product_title || item.title || "Agra Petha",
        quantity: item.quantity,
        price: item.unit_price || 0,
      })),
    })
  }, [cart?.id])

  useEffect(() => {
    setCurrentCart(cart)
  }, [cart])

  useEffect(() => {
    const handleCartUpdate = (e: CustomEvent) => {
      if (e.detail?.cart) {
        setCurrentCart(e.detail.cart)
      }
    }
    window.addEventListener("cartUpdated" as any, handleCartUpdate)
    return () => window.removeEventListener("cartUpdated" as any, handleCartUpdate)
  }, [])

  const productItemsSubtotal = (currentCart?.items || [])
    .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
    .reduce((sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1), 0)
  const itemsSubtotal = (currentCart?.item_subtotal ?? (currentCart?.subtotal ?? 0))
  const discountTotal = currentCart?.discount_total ?? 0
  const netItemsTotal = Math.max(0, itemsSubtotal - discountTotal)
  const isIntl = countryCode.toLowerCase() !== "in" || (currentCart?.currency_code || "").toLowerCase() === "usd"
  const isFreeShipping = isIntl ? netItemsTotal >= intlThreshold : isThresholdMet(netItemsTotal)

  const deliveryShippingMethods = (currentCart?.shipping_methods || []).filter(
    (m: any) => !["cod_fee", "transit_protection"].includes(m?.data?.type)
  )
  const feeShippingAmount = (currentCart?.shipping_methods || [])
    .filter((m: any) => ["cod_fee", "transit_protection"].includes(m?.data?.type))
    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0)

  const fallbackShippingFromCart = Math.max(
    0,
    Number(currentCart?.shipping_subtotal ?? currentCart?.shipping_total ?? 0) - feeShippingAmount
  )
  const hasShippingMethod = Boolean(
    deliveryShippingMethods.length > 0 ||
    fallbackShippingFromCart > 0 ||
    isFreeShipping
  )
  const atAddressStep = (!currentCart?.shipping_address?.address_1 || !currentCart?.email) && !hasShippingMethod
  const shippingPlaceholder = isFreeShipping 
    ? "Free shipping" 
    : (atAddressStep ? "Enter your shipping address" : "Calculated at checkout")

  const rawShippingMethodAmount = deliveryShippingMethods[0]?.amount ?? fallbackShippingFromCart
  const dynamicShippingSubtotal = isFreeShipping ? 0 : Number(rawShippingMethodAmount)
  const dynamicTotal = netItemsTotal + dynamicShippingSubtotal + feeShippingAmount

  const displayCart = {
    ...currentCart,
    shipping_subtotal: dynamicShippingSubtotal + feeShippingAmount,
    shipping_total: dynamicShippingSubtotal + feeShippingAmount,
    total: dynamicTotal,
  }

  // Fetch live products for impulse add
  useEffect(() => {
    fetch(`/api/products/popular?limit=2&countryCode=${countryCode}`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.products) {
          setUpsellSnacks(data.products)
        }
      })
      .catch((err) => console.error("Error loading checkout cross-sells:", err))
  }, [countryCode])

  const handleQuickAdd = async (item: any) => {
    if (!item?.variantId) return
    setAddingId(item.id)
    try {
      const addRes = await addToCart({
        variantId: item.variantId,
        quantity: 1,
        countryCode,
      })
      if (addRes?.success) {
        setAddedIds((prev) => [...prev, item.id])
        if (typeof window !== "undefined") {
          window.location.reload()
        }
      }
    } catch (e) {
      console.error("Failed to add cross-sell snack:", e)
    } finally {
      setAddingId(null)
    }
  }

  return (
    <div className="sticky top-20 flex flex-col gap-y-6">
      {/* Order Summary Card */}
      <div className="w-full bg-white flex flex-col p-6 sm:p-8 rounded-3xl shadow-xs border border-amber-200/60">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <h2 className="font-cormorant text-2xl font-bold text-slate-900">
            Order Summary
          </h2>
          <span className="font-jakarta text-xs font-bold text-amber-900 bg-amber-100/80 px-2.5 py-1 rounded-full border border-amber-200/60">
            {(() => {
              const count = (currentCart?.items || []).filter(
                (i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
              ).length
              return `${count} ${count === 1 ? "Item" : "Items"}`
            })()}
          </span>
        </div>

        {/* Totals */}
        <div className="py-4">
          <CartTotals 
            totals={displayCart} 
            shippingPlaceholder={shippingPlaceholder}
            taxPlaceholder="All taxes included" 
          />

          {(() => {
            const meta = (currentCart?.metadata || {}) as Record<string, any>
            const mode = meta.payment_split_mode as string | undefined
            if (!mode) return null
            const advancePaid = Number(meta.advance_paid ?? (mode === "prepaid" ? dynamicTotal : 0))
            const codDue = Number(meta.cod_balance_due ?? 0)
            return (
              <div className="mt-3 rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3 text-xs font-jakarta space-y-1">
                <div className="flex justify-between text-slate-700">
                  <span>Payment Plan:</span>
                  <span className="font-bold text-slate-900 uppercase">
                    {mode === "prepaid"
                      ? "100% Online (5% Extra OFF)"
                      : mode === "partial_50"
                      ? "50% Advance + 50% COD"
                      : "100% Cash on Delivery"}
                  </span>
                </div>
                {mode !== "prepaid" && (
                  <>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Payable Online Today:</span>
                      <span className="font-mono">{formatCurrencyAmount(advancePaid, currentCart?.currency_code || "inr")}</span>
                    </div>
                    <div className="flex justify-between text-amber-900 font-bold">
                      <span>Balance on Delivery (COD):</span>
                      <span className="font-mono">{formatCurrencyAmount(codDue, currentCart?.currency_code || "inr")}</span>
                    </div>
                  </>
                )}
              </div>
            )
          })()}
        </div>

        <div className="h-px bg-slate-100 my-2" />

        {/* Items Preview */}
        <div className="py-2">
          <ItemsPreviewTemplate cart={currentCart} />
        </div>

        <div className="h-px bg-slate-100 my-4" />

        {/* Promo Code Input */}
        <div>
          <DiscountCode cart={currentCart} />
        </div>
      </div>

      {/* Cross-Sell / Impulse Snack Row */}
      {upsellSnacks.length > 0 && (
        <div className="w-full bg-amber-50/70 border border-amber-200/80 rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-jakarta font-bold text-amber-900 uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5 text-petha-amber" />
            <span>Add Royal Agra Snacks (Best with Petha):</span>
          </div>

          <div className="space-y-2.5">
            {upsellSnacks.map((snack: any) => {
              const isAdded = addedIds.includes(snack.id)
              const snackPrice = calculatePrice(snack.price, isFreeShipping)
              return (
                <div
                  key={snack.id}
                  className="flex items-center justify-between p-2.5 bg-white rounded-2xl border border-amber-200/60 shadow-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl overflow-hidden relative bg-amber-100/50 flex-shrink-0">
                      <Image src={snack.thumbnail || "/hero_image.webp"} alt={snack.title} fill className="object-cover" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-jakarta text-xs font-bold text-slate-800 leading-tight truncate">
                        {snack.title}
                      </h4>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {formatCurrencyAmount(snackPrice.discountedPrice, currentCart?.currency_code || (isIntl ? "usd" : "inr"))}
                        </span>
                        {snackPrice.isDiscounted && (
                          <>
                            <span className="font-mono text-[10px] text-slate-400 line-through">
                              {formatCurrencyAmount(snack.price, currentCart?.currency_code || (isIntl ? "usd" : "inr"))}
                            </span>
                            <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded font-jakarta">
                              {snackPrice.discountPercent}% OFF
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleQuickAdd(snack)}
                    disabled={isAdded || addingId === snack.id}
                    className={`px-3 py-1.5 rounded-xl font-jakarta text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 flex-shrink-0 ${
                      isAdded
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 hover:bg-petha-amber hover:text-white text-amber-950"
                    }`}
                  >
                    {isAdded ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" /> Added
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" /> + Add
                      </>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Trust & Guarantee Box */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2 text-xs font-jakarta text-slate-600">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-petha-amber flex-shrink-0" />
          <span>{isIntl ? "Tracked Global Air Express" : "Express Nationwide Dispatch"}</span>
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>Freshness Guarantee</span>
        </div>
      </div>
    </div>
  )
}

export default CheckoutSummary
