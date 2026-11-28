import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestShiprocketPickup } from "../../../../util/shiprocket"
import { appendAuditLog } from "../../../../util/checkout-settings"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { shipment_id } = (req.body || {}) as any
  if (!shipment_id) {
    return res.status(400).json({ error: "shipment_id is required" })
  }
  try {
    const result = await requestShiprocketPickup(shipment_id)
    await appendAuditLog(req.scope, {
      category: "shiprocket",
      action: "Pickup Scheduled",
      status: "success",
      detail: `Shipment ID: ${shipment_id}`,
    })
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(err?.statusCode || 500).json({ error: err.message || "Failed to schedule Shiprocket pickup" })
  }
}
