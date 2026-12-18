"use client"

import { useParams } from "next/navigation"
import { getProductPrice } from "@lib/util/get-product-price"
import { formatCurrencyAmount } from "@lib/util/money"
import { usePromotion } from "@lib/context/promotion-context"
import { HttpTypes } from "@medusajs/types"

export default function ProductPrice({
  product,
  variantId,
}: {
  product: HttpTypes.StoreProduct
  variantId?: string
}) {
  const { threshold, intlThreshold, calculatePrice } = usePromotion()

  const { cheapestPrice, variantPrice } = getProductPrice({
    product,
    variantId,
  })

  const selectedPrice = variantId ? variantPrice : cheapestPrice

  if (!selectedPrice) {
    return <div className="block w-32 h-8 bg-slate-100 rounded animate-pulse" />
  }

  const params = useParams()
  const urlCountry = String(params?.countryCode || "in").toLowerCase()
  const isIntlEligible =
    product?.metadata?.international_eligible === true ||
    String(product?.metadata?.international_eligible).toLowerCase() === "true"
  if (urlCountry !== "in" && !isIntlEligible) {
    return (
      <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-jakarta font-bold text-slate-700">
        🇮🇳 Ships within India Only
      </div>
    )
  }

  const rawNum = selectedPrice.calculated_price_number || 0
  const currencyCode = selectedPrice.currency_code || "inr"
  const isIntl = String(currencyCode).toLowerCase() !== "inr"
  const shippingThresholdLabel = isIntl ? `US$${intlThreshold}` : `₹${threshold}`
  const { discountedPrice, isDiscounted, discountPercent } = calculatePrice(rawNum)

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="font-mono text-3xl sm:text-4xl font-bold text-slate-900">
          {formatCurrencyAmount(isDiscounted ? discountedPrice : rawNum, currencyCode)}
        </span>
        {isDiscounted ? (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-lg sm:text-xl text-slate-400 line-through">
              {formatCurrencyAmount(rawNum, currencyCode)}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-100/90 text-emerald-800 font-jakarta text-xs font-bold border border-emerald-200/90 shadow-2xs">
              {discountPercent}% OFF APPLIED
            </span>
          </div>
        ) : (
          <span className="px-2.5 py-1 rounded-full bg-emerald-100/80 text-emerald-900 font-jakarta text-xs font-bold border border-emerald-200/80 shadow-2xs">
            FREE Delivery on orders {shippingThresholdLabel}+
          </span>
        )}
      </div>
      <p className="text-xs font-jakarta text-emerald-700 font-medium flex items-center gap-1.5">
        <span>✨</span>
        <span>
          {isDiscounted
            ? `Special ${discountPercent}% discount auto-applied · Free express shipping on ${shippingThresholdLabel}+`
            : `Free express shipping on orders above ${shippingThresholdLabel}`}
        </span>
      </p>
      <p className="text-[11px] font-jakarta font-semibold text-slate-500">
        ✨ Inclusive of all taxes · Vacuum Sealed Agra Dispatch
      </p>
    </div>
  )
}
