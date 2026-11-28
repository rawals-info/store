"use client"

import { XMark } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Help from "@modules/order/components/help"
import Items from "@modules/order/components/items"
import OrderDetails from "@modules/order/components/order-details"
import OrderSummary from "@modules/order/components/order-summary"
import PaymentDetails from "@modules/order/components/payment-details"
import ShippingDetails from "@modules/order/components/shipping-details"
import { addToCart } from "@lib/data/cart"
import { useParams, useRouter } from "next/navigation"
import React, { useState } from "react"

type OrderDetailsTemplateProps = {
  order: HttpTypes.StoreOrder
}

const OrderDetailsTemplate: React.FC<OrderDetailsTemplateProps> = ({
  order,
}) => {
  const [reordering, setReordering] = useState(false)
  const router = useRouter()
  const countryCode = (useParams()?.countryCode as string) || "in"

  const handleReorder = async () => {
    setReordering(true)
    try {
      const sweetItems = (order.items || []).filter(
        (i: any) => i?.variant_id && !["cod_fee", "transit_protection"].includes(i?.metadata?.type)
      )
      for (const item of sweetItems) {
        await addToCart({
          variantId: item.variant_id!,
          quantity: item.quantity || 1,
          countryCode,
        })
      }
      router.push(`/${countryCode}/cart`)
    } finally {
      setReordering(false)
    }
  }

  return (
    <div className="flex flex-col justify-center gap-y-4">
      <div className="flex gap-2 justify-between items-center">
        <h1 className="text-2xl-semi">Order details</h1>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleReorder}
            disabled={reordering}
            className="px-3.5 py-2 rounded-xl bg-petha-amber hover:bg-petha-saffron text-white font-jakarta text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            {reordering ? "Adding to Box..." : "↻ Buy Again / Reorder"}
          </button>
          <LocalizedClientLink
            href="/account/orders"
            className="flex gap-2 items-center text-ui-fg-subtle hover:text-ui-fg-base"
            data-testid="back-to-overview-button"
          >
            <XMark /> Back to overview
          </LocalizedClientLink>
        </div>
      </div>
      <div
        className="flex flex-col gap-4 h-full bg-white w-full"
        data-testid="order-details-container"
      >
        <OrderDetails order={order} showStatus />
        <Items order={order} />
        <ShippingDetails order={order} />
        <OrderSummary order={order} />
        <PaymentDetails order={order} />
        <Help />
      </div>
    </div>
  )
}

export default OrderDetailsTemplate
