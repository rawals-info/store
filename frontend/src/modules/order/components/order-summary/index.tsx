import CartTotals from "@modules/common/components/cart-totals"
import { HttpTypes } from "@medusajs/types"

type OrderSummaryProps = {
  order: HttpTypes.StoreOrder
}

const OrderSummary = ({ order }: OrderSummaryProps) => {
  return (
    <div className="space-y-3">
      <h2 className="font-cormorant text-2xl font-bold text-slate-900">Order Summary</h2>
      <CartTotals
        totals={order as any}
        shippingPlaceholder="FREE"
        taxPlaceholder="All taxes included"
        totalLabel="Order Total"
      />
    </div>
  )
}

export default OrderSummary
