import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/framework/types"
import { cancelShiprocketOrder } from "../../../../util/shiprocket"
import { appendAuditLog } from "../../../../util/checkout-settings"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { sr_order_id, order_id } = (req.body || {}) as any
  if (!sr_order_id) {
    return res.status(400).json({ error: "sr_order_id is required" })
  }
  try {
    const result = await cancelShiprocketOrder(sr_order_id)
    if (order_id) {
      const orderService = req.scope.resolve<IOrderModuleService>(Modules.ORDER)
      const order = await orderService.retrieveOrder(order_id, { select: ["id", "metadata"] })
      await orderService.updateOrders(order_id, {
        metadata: {
          ...(order?.metadata || {}),
          shiprocket_status: "Cancelled",
          shiprocket_cancelled_at: new Date().toISOString(),
        },
      })
    }
    await appendAuditLog(req.scope, {
      category: "shiprocket",
      action: "Shipment Cancelled",
      status: "warning",
      order_id,
      detail: `Shiprocket Order ID: ${sr_order_id}`,
    })
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(err?.statusCode || 500).json({ error: err.message || "Failed to cancel Shiprocket order" })
  }
}
