"use client"

import { convertToLocale } from "@lib/util/money"
import React from "react"

interface CartTotalsProps {
  totals: {
    total?: number | null
    subtotal?: number | null
    tax_total?: number | null
    shipping_total?: number | null
    discount_total?: number | null
    gift_card_total?: number | null
    currency_code: string
    shipping_subtotal?: number | null
    promotions?: any[]
  },
  placeholder?: string,
  shippingPlaceholder?: string,
  taxPlaceholder?: string,
  totalLabel?: string
}

const CartTotals: React.FC<CartTotalsProps> = ({
  totals,
  placeholder = "Continue for price",
  shippingPlaceholder,
  taxPlaceholder,
  totalLabel = "Estimated Total"
}) => {
  const {
    currency_code,
    total,
    subtotal,
    tax_total,
    discount_total,
    gift_card_total,
    shipping_subtotal,
    promotions,
  } = totals

  // Separate system fees (cod_fee, transit_protection) from shipping_methods (or legacy items)
  const lineItems: any[] = Array.isArray((totals as any).items) ? (totals as any).items : []
  const shippingMethods: any[] = Array.isArray((totals as any).shipping_methods) ? (totals as any).shipping_methods : []

  const itemCodFee = lineItems
    .filter((i: any) => i?.metadata?.type === "cod_fee")
    .reduce((sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1), 0)
  const itemProtFee = lineItems
    .filter((i: any) => i?.metadata?.type === "transit_protection")
    .reduce((sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1), 0)

  const meta = ((totals as any).metadata || {}) as Record<string, any>
  const smCodFee = shippingMethods
    .filter((m: any) => m?.data?.type === "cod_fee")
    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0)
  const smProtFee = shippingMethods
    .filter((m: any) => m?.data?.type === "transit_protection")
    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0)

  const codFeeAmount = smCodFee || itemCodFee || Number(meta.cod_fee || 0)
  const protectionFeeAmount = smProtFee || itemProtFee || Number(meta.protection_fee || 0)

  // Group individual discount adjustments by code (e.g. SWEET20, PREPAID5)
  const discountMap = new Map<string, number>()
  for (const item of lineItems) {
    for (const adj of item.adjustments || []) {
      const code = adj.code || "PROMO"
      discountMap.set(code, (discountMap.get(code) || 0) + Number(adj.amount || 0))
    }
  }
  const individualDiscounts = Array.from(discountMap.entries()).filter(([, amt]) => amt > 0)

  const rawItemsSubtotal = (totals as any).item_subtotal ?? (subtotal ?? 0)
  const itemsSubtotal = Math.max(0, rawItemsSubtotal - itemCodFee - itemProtFee)

  // Use specific placeholders if provided, otherwise fall back to the general placeholder
  const finalShippingPlaceholder = shippingPlaceholder || placeholder
  const finalTaxPlaceholder = taxPlaceholder || placeholder

  const promoCodeName = promotions?.[0]?.code

  // Check delivery-only shipping amount across both cart and order formats
  const deliveryMethod = shippingMethods.find((m: any) => !["cod_fee", "transit_protection"].includes(m?.data?.type))
  const effectiveFeeInShipping = smCodFee + smProtFee || (shippingMethods.length === 0 ? Number(meta.cod_fee || 0) + Number(meta.protection_fee || 0) : 0)
  const rawShippingVal =
    shipping_subtotal !== undefined && shipping_subtotal !== null
      ? Math.max(0, shipping_subtotal - effectiveFeeInShipping)
      : typeof totals.shipping_total === "number"
      ? Math.max(0, totals.shipping_total - effectiveFeeInShipping)
      : deliveryMethod?.total
  const rawShipping = rawShippingVal
  const hasShipping = typeof rawShipping === "number" && (Boolean(deliveryMethod) || rawShipping > 0)

  return (
    <div>
      <div className="flex flex-col gap-y-2.5 text-xs font-jakarta text-slate-600">
        <div className="flex items-center justify-between">
          <span>Subtotal (Items)</span>
          <span className="font-mono text-sm font-bold text-slate-800" data-testid="cart-subtotal" data-value={itemsSubtotal || 0}>
            {convertToLocale({ amount: itemsSubtotal ?? 0, currency_code })}
          </span>
        </div>

        {individualDiscounts.length > 0 ? (
          <>
            {individualDiscounts.map(([code, amt]) => (
              <div key={code} className="flex items-center justify-between text-emerald-700 font-semibold">
                <span>
                  {code === "PREPAID5"
                    ? "⚡ Prepaid Bonus (PREPAID5 · 5% OFF)"
                    : code === "ROUND_OFF"
                    ? "Round Off (Invoice Rounding)"
                    : `🏷️ Coupon (${code})`}
                </span>
                <span className="font-mono text-sm font-bold">
                  - {convertToLocale({ amount: amt, currency_code })}
                </span>
              </div>
            ))}
            {individualDiscounts.length >= 2 && (
              <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                <span>🎉 {individualDiscounts.length} Discounts Stacked! Total Saved</span>
                <span className="font-mono">
                  {convertToLocale({
                    amount: individualDiscounts.reduce((s, [, a]) => s + a, 0),
                    currency_code,
                  })}
                </span>
              </div>
            )}
          </>
        ) : !!discount_total ? (
          <div className="flex items-center justify-between text-emerald-700 font-semibold">
            <span>Special Discount {promoCodeName ? `(${promoCodeName})` : ""}</span>
            <span
              className="font-mono text-sm font-bold"
              data-testid="cart-discount"
              data-value={discount_total || 0}
            >
              - {convertToLocale({ amount: discount_total ?? 0, currency_code })}
            </span>
          </div>
        ) : null}

        {codFeeAmount > 0 && (
          <div className="flex items-center justify-between text-amber-800 font-semibold">
            <span>COD Handling Fee</span>
            <span className="font-mono text-xs font-bold">
              + {convertToLocale({ amount: codFeeAmount, currency_code })}
            </span>
          </div>
        )}

        {protectionFeeAmount > 0 && (
          <div className="flex items-center justify-between text-emerald-700 font-semibold">
            <span>Transit Protection (2%)</span>
            <span className="font-mono text-xs font-bold">
              + {convertToLocale({ amount: protectionFeeAmount, currency_code })}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span>Shipping &amp; Handling</span>
          {hasShipping ? (
            rawShipping > 0 ? (
              <span className="font-mono text-xs font-semibold text-slate-800" data-testid="cart-shipping" data-value={rawShipping}>
                {convertToLocale({ amount: rawShipping, currency_code })}
              </span>
            ) : (
              <span className="font-jakarta text-xs font-bold text-emerald-700" data-testid="cart-shipping" data-value={0}>
                FREE
              </span>
            )
          ) : (
            <span className="font-jakarta text-xs font-medium text-slate-500" data-testid="cart-shipping" data-value={0}>
              {finalShippingPlaceholder}
            </span>
          )}
        </div>

        <div className="flex justify-between items-center">
          <span>GST / Taxes</span>
          <span
            className="text-xs font-semibold text-emerald-700"
            data-testid="cart-taxes"
            data-value={tax_total || 0}
          >
            {typeof tax_total === "number" && tax_total > 0
              ? convertToLocale({ amount: tax_total, currency_code })
              : (taxPlaceholder || "Included in Price")}
          </span>
        </div>

        {!!gift_card_total && (
          <div className="flex items-center justify-between text-emerald-700 font-semibold">
            <span>Gift card</span>
            <span
              className="font-mono text-sm font-bold"
              data-testid="cart-gift-card-amount"
              data-value={gift_card_total || 0}
            >
              - {convertToLocale({ amount: gift_card_total ?? 0, currency_code })}
            </span>
          </div>
        )}
      </div>

      <div className="h-px w-full bg-slate-100 my-3.5" />

      <div className="flex items-center justify-between text-slate-900">
        <span className="font-jakarta text-sm font-bold">{totalLabel}</span>
        <span
          className="font-mono text-2xl font-bold text-slate-900"
          data-testid="cart-total"
          data-value={total || 0}
        >
          {convertToLocale({ amount: total ?? 0, currency_code })}
        </span>
      </div>
    </div>
  )
}

export default CartTotals
