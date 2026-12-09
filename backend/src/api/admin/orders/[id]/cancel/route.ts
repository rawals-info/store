import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  Modules,
  OrderWorkflowEvents,
  PaymentCollectionStatus,
} from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id

  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "canceled_at",
        "items.id",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "payment_collections.id",
        "payment_collections.payments.id",
        "payment_collections.payments.captures.id",
      ],
      filters: { id: orderId },
    })

    const order = orders?.[0]
    if (!order) {
      return res.status(404).json({ message: `Order ${orderId} not found` })
    }

    if (order.status === "canceled" || order.canceled_at) {
      return res.status(400).json({ message: "Order is already canceled." })
    }

    const activeFulfillments = (order.fulfillments || []).filter((f: any) => !f.canceled_at)
    if (activeFulfillments.length > 0) {
      return res.status(400).json({
        message: "Cannot cancel an order with active fulfillments. Cancel fulfillments first.",
      })
    }

    // 1. Release inventory reservations for order line items
    const lineItemIds = (order.items || []).map((i: any) => i?.id).filter(Boolean)
    if (lineItemIds.length > 0) {
      try {
        const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
        if (typeof inventoryService.deleteReservationItemsByLineItem === "function") {
          await inventoryService.deleteReservationItemsByLineItem(lineItemIds)
        }
      } catch (invErr) {
        console.warn("[AdminCancel] Could not delete inventory reservations:", invErr)
      }
    }

    // 2. Cancel ONLY uncaptured payments (e.g., COD / pending authorizations). Never auto-refund captured Razorpay payments!
    const paymentModule = req.scope.resolve(Modules.PAYMENT) as any
    const paymentCollections: any[] = Array.isArray(order.payment_collections) ? order.payment_collections : []
    for (const pc of paymentCollections) {
      const payments: any[] = Array.isArray(pc?.payments) ? pc.payments : []
      for (const p of payments) {
        const hasCaptures = Array.isArray(p?.captures) && p.captures.length > 0
        if (!hasCaptures && p?.id) {
          try {
            await paymentModule.cancelPayment(p.id)
          } catch (payErr) {
            console.warn(`[AdminCancel] Could not cancel uncaptured payment ${p.id}:`, payErr)
          }
        }
      }
    }

    // Mark payment collection canceled only if no captured payments exist
    const hasAnyCaptured = paymentCollections.some((pc: any) =>
      (pc?.payments || []).some((p: any) => Array.isArray(p?.captures) && p.captures.length > 0)
    )
    if (!hasAnyCaptured && paymentCollections.length > 0) {
      try {
        await paymentModule.updatePaymentCollections(
          paymentCollections.map((pc: any) => ({
            id: pc.id,
            status: PaymentCollectionStatus.CANCELED,
          }))
        )
      } catch (pcErr) {
        console.warn("[AdminCancel] Could not update payment collection status:", pcErr)
      }
    }

    // 3. Cancel the order in Medusa
    const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
    await orderService.cancel(orderId)

    // 4. Emit order.canceled so order-canceled-email subscriber sends accurate refund/policy status
    try {
      const eventBus = req.scope.resolve(Modules.EVENT_BUS) as any
      await eventBus.emit({
        name: OrderWorkflowEvents.CANCELED,
        data: { id: orderId },
      })
    } catch (evtErr) {
      console.warn("[AdminCancel] Could not emit order.canceled event:", evtErr)
    }

    // 5. Refetch order in Medusa Admin format
    const fields = (req as any).queryConfig?.fields || ["id", "status", "canceled_at"]
    const { data: updatedOrders } = await query.graph({
      entity: "order",
      fields,
      filters: { id: orderId },
    })

    return res.status(200).json({ order: updatedOrders?.[0] || order })
  } catch (err: any) {
    console.error("[AdminCancel] Error cancelling order:", err)
    return res.status(500).json({ message: err?.message || "Failed to cancel order" })
  }
}
