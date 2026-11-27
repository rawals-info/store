import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { cancelDelhiveryShipment } from "../../../../util/delhivery"
import { appendAuditLog } from "../../../../util/checkout-settings"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { waybill, order_id } = (req.body || {}) as any
  if (!waybill) {
    return res.status(400).json({ error: "waybill is required" })
  }

  try {
    const result = await cancelDelhiveryShipment(waybill)

    if (order_id) {
      const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
      const order = await orderService.retrieveOrder(order_id)
      await orderService.updateOrders(order_id, {
        metadata: {
          ...(order.metadata || {}),
          delhivery_status: "Cancelled",
          delhivery_cancelled_at: new Date().toISOString(),
        },
      })
    }

    await appendAuditLog(req.scope, {
      category: "delhivery",
      action: "Shipment Cancelled",
      status: "warning",
      order_id,
      waybill,
      detail: `Cancelled Delhivery AWB ${waybill}`,
    })
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to cancel Delhivery shipment" })
  }
}
