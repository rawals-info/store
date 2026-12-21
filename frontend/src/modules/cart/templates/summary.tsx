"use client"

import { Button } from "@medusajs/ui"
import CartTotals from "@modules/common/components/cart-totals"
import DiscountCode from "@modules/checkout/components/discount-code"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { HttpTypes } from "@medusajs/types"
import { trackBeginCheckout } from "@lib/analytics/google-analytics"
import { usePromotion } from "@lib/context/promotion-context"
import { formatCurrencyAmount } from "@lib/util/money"

type SummaryProps = {
  cart: HttpTypes.StoreCart & {
    promotions: HttpTypes.StorePromotion[]
  }
}

const Summary = ({ cart }: SummaryProps) => {
  const { threshold, intlThreshold } = usePromotion()
  const currencyCode = cart.currency_code || "inr"
  const isIntl = String(currencyCode).toLowerCase() !== "inr"
  const activeThreshold = isIntl ? intlThreshold : threshold
  const productSubtotal = (cart.items || [])
    .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
    .reduce((sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1), 0)
  const remainingForFree = Math.max(0, activeThreshold - productSubtotal)
  const progressPct = Math.min(100, Math.round((productSubtotal / Math.max(1, activeThreshold)) * 100))
  const handleProceedToCheckout = () => {
    trackBeginCheckout({
      cartId: cart.id,
      total: cart.total || 0,
      currency: String(cart.currency_code || "INR").toUpperCase(),
      coupon: cart.promotions?.[0]?.code || undefined,
      items: (cart.items || []).map((item) => ({
        id: item.id,
        title: item.product_title || item.title || "Agra Petha",
        quantity: item.quantity,
        price: item.unit_price || 0,
      })),
    })
  }

  return (
    <div className="flex flex-col gap-y-5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <h2 className="font-cormorant text-2xl font-bold text-slate-900">Order Summary</h2>
        {cart.promotions && cart.promotions.length > 0 && (
          <span className="font-jakarta text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
            🎉 {cart.promotions[0]?.code || "Discount"} Applied
          </span>
        )}
      </div>
      {/* Savings & Free Shipping Progress Bar */}
      <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between text-xs font-jakarta font-semibold text-slate-800">
          {remainingForFree > 0 ? (
            <span>
              Add <strong className="text-petha-amber font-mono">{formatCurrencyAmount(isIntl ? Number(remainingForFree.toFixed(2)) : Math.ceil(remainingForFree), currencyCode)}</strong> for{" "}
              <strong className="text-emerald-700">FREE Shipping + 20% OFF</strong>!
            </span>
          ) : (
            <span className="text-emerald-800 font-bold">
              🎉 FREE Express Shipping + 20% OFF Unlocked!
            </span>
          )}
          <span className="font-mono text-[11px] text-slate-500">{progressPct}%</span>
        </div>
        <div className="w-full h-2 rounded-full bg-amber-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
      <DiscountCode cart={cart} />
      <div className="h-px bg-slate-100 my-1"></div>
      <CartTotals 
        totals={cart}
        shippingPlaceholder={remainingForFree === 0 || (cart.shipping_methods?.length ?? 0) > 0 ? "FREE" : "Calculated at checkout"}
        taxPlaceholder="Enjoy tax‑free shopping"
      />
      {/* 100% Prepaid Extra Discount Nudge (India Only, where COD is an option) */}
      {!isIntl && (
        <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-3.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-jakarta text-xs font-bold text-emerald-900">
              ⚡ Pay 100% Online &amp; Save Extra 5%
            </span>
            <span className="font-mono text-xs font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
              -{formatCurrencyAmount(Math.max(1, Math.round(Math.max(0, (cart.item_subtotal ?? cart.subtotal ?? 0) - (cart.discount_total ?? 0)) * 0.05)), currencyCode)}
            </span>
          </div>
          <p className="font-jakarta text-[11px] text-emerald-800">
            Select <strong>Pay 100% Online (UPI/Cards)</strong> at checkout to stack an extra 5% OFF + Priority Dispatch (₹0 COD fees).
          </p>
        </div>
      )}
      <LocalizedClientLink
        href="/checkout"
        data-testid="checkout-button"
        className="w-full"
        onClick={handleProceedToCheckout}
      >
        <Button className="w-full h-12 rounded-2xl font-jakarta font-bold text-xs uppercase tracking-wider transition-all duration-200 bg-petha-amber hover:bg-petha-saffron text-white shadow-lg hover:shadow-xl cursor-pointer">
          Proceed to Secure Checkout →
        </Button>
      </LocalizedClientLink>
    </div>
  )
}

export default Summary
