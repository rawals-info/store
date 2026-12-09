import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { createOrderShipmentWorkflow } from "@medusajs/core-flows"
import {
  formatCourierName,
  normalizeShipmentLabels,
} from "../../../../../../../util/tracking-and-email-helpers"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id
  const fulfillmentId = req.params.fulfillment_id
  const body = ((req as any).validatedBody || req.body || {}) as Record<string, any>

  const { labels: normalizedLabels, detectedCourierCode } = normalizeShipmentLabels(body.labels)

  // Save detected courier metadata BEFORE createOrderShipmentWorkflow emits shipment.created
  if (detectedCourierCode || normalizedLabels.length > 0) {
    try {
      const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
      const order = await orderService.retrieveOrder(orderId, { select: ["id", "metadata"] })
      const meta = (order?.metadata || {}) as Record<string, any>
      const firstLabel = normalizedLabels[0]
      await orderService.updateOrders(orderId, {
        metadata: {
          ...meta,
          ...(detectedCourierCode
            ? {
                manual_courier: detectedCourierCode,
                manual_courier_name: formatCourierName(detectedCourierCode),
              }
            : {}),
          ...(firstLabel
            ? {
                manual_waybill: firstLabel.tracking_number,
                manual_tracking_url: firstLabel.tracking_url,
              }
            : {}),
        },
      })
    } catch (metaErr) {
      console.warn("[AdminShipments] Could not update courier metadata:", metaErr)
    }
  }

  await createOrderShipmentWorkflow(req.scope).run({
    input: {
      ...body,
      order_id: orderId,
      fulfillment_id: fulfillmentId,
      items: body.items ?? [],
      labels: normalizedLabels,
    },
  })

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
  const fields = (req as any).queryConfig?.fields || ["id", "fulfillments.*", "fulfillments.labels.*"]
  const { data: orders } = await query.graph({
    entity: "order",
    fields,
    filters: { id: orderId },
  })

  return res.status(200).json({ order: orders?.[0] })
}
