import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, PaymentEvents } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { refundPaymentWorkflow } from "@medusajs/core-flows"
import {
  computeRemainingRefundable,
  validateRefundRequest,
} from "../../../../../util/refund-helpers"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const paymentId = req.params.id
  const body = ((req as any).validatedBody || req.body || {}) as {
    amount?: number | string
    note?: string
  }

  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: payments } = await query.graph({
      entity: "payment",
      fields: [
        "id",
        "amount",
        "currency_code",
        "provider_id",
        "payment_collection_id",
        "refunds.*",
        "payment_collection.order.id",
        "payment_collection.order.display_id",
        "payment_collection.order.email",
        "payment_collection.order.summary",
        "payment_collection.order.metadata",
        "payment_collection.order.shipping_address.first_name",
      ],
      filters: { id: paymentId },
    })

    const payment = payments?.[0]
    if (!payment) {
      return res.status(404).json({ message: `Payment ${paymentId} not found` })
    }

    const order = payment.payment_collection?.order
    const meta = (order?.metadata || {}) as Record<string, any>

    const balance = computeRemainingRefundable({
      capturedAmount: Number(payment.amount || 0),
      medusaRefunds: payment.refunds,
      manualRefundTotalInr: meta.manual_refund_total_inr,
    })

    const requestedAmount = body.amount != null ? body.amount : balance.remainingRefundable
    const check = validateRefundRequest(requestedAmount, balance)
    if (!check.valid) {
      return res.status(400).json({ message: check.error })
    }

    const pendingDifference = Number(
      order?.summary?.raw_pending_difference ?? order?.summary?.pending_difference ?? 0
    )

    let usedCoreWorkflow = false
    // Use Medusa's built-in workflow when pending_difference allows it and no prior manual refund offset exists
    if (
      order &&
      pendingDifference < 0 &&
      check.amount <= Math.abs(pendingDifference) + 0.001 &&
      Number(meta.manual_refund_total_inr || 0) === 0
    ) {
      await refundPaymentWorkflow(req.scope).run({
        input: {
          payment_id: paymentId,
          amount: check.amount,
          created_by: (req as any).auth_context?.actor_id,
        },
      })
      usedCoreWorkflow = true
    } else {
      // Direct/Goodwill/Partial refund bypassing validateRefundStep's pending_difference < 0 check
      const paymentModule = req.scope.resolve(Modules.PAYMENT) as any
      const updatedPayment = await paymentModule.refundPayment({
        payment_id: paymentId,
        amount: check.amount,
        note: body.note,
        created_by: (req as any).auth_context?.actor_id,
      })

      const latestRefund = Array.isArray(updatedPayment?.refunds)
        ? updatedPayment.refunds[updatedPayment.refunds.length - 1]
        : undefined

      if (order?.id) {
        const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
        await orderService.addOrderTransactions([
          {
            order_id: order.id,
            amount: -check.amount,
            currency_code: payment.currency_code || "inr",
            reference: "refund",
            reference_id: latestRefund?.id || `${paymentId}_${Date.now()}`,
          },
        ])
      }

      try {
        const eventBus = req.scope.resolve(Modules.EVENT_BUS) as any
        await eventBus.emit({
          name: PaymentEvents.REFUNDED,
          data: {
            id: paymentId,
            order_id: order?.id,
            amount: check.amount,
            reason: body.note || undefined,
          },
        })
      } catch (evtErr) {
        console.warn("[AdminRefund] Event emit warning:", evtErr)
      }
    }

    // Core workflow path emits payment.refunded without amount/reason, so email is handled by order-refunded-email subscriber.
    if (usedCoreWorkflow && order?.email && !body.note) {
      // already handled by order-refunded-email subscriber
    }

    // Refetch payment in the exact format Medusa Admin expects
    const fields = (req as any).queryConfig?.fields || [
      "id",
      "amount",
      "currency_code",
      "provider_id",
      "data",
      "refunds.*",
      "captures.*",
    ]
    const { data: refetched } = await query.graph({
      entity: "payment",
      fields,
      filters: { id: paymentId },
    })

    return res.status(200).json({ payment: refetched?.[0] || payment })
  } catch (err: any) {
    console.error("[AdminRefund] Error refunding payment:", err)
    return res.status(err?.type === "invalid_data" ? 400 : 500).json({
      message: err?.message || "Failed to refund payment",
    })
  }
}
