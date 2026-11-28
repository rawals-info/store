import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getShiprocketLabel } from "../../../../util/shiprocket"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const shipmentId = String(req.query?.shipment_id || "").trim()
  if (!shipmentId) {
    return res.status(400).json({ error: "shipment_id query param is required" })
  }
  try {
    const data = await getShiprocketLabel(shipmentId)
    return res.status(200).json(data)
  } catch (err: any) {
    return res.status(err?.statusCode || 500).json({ error: err.message || "Failed to generate label" })
  }
}
