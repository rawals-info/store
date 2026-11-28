import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { trackShiprocketShipment } from "../../../../../util/shiprocket"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const waybill = req.params.waybill
  if (!waybill) {
    return res.status(400).json({ error: "waybill is required" })
  }
  try {
    const data = await trackShiprocketShipment(waybill)
    return res.status(200).json(data)
  } catch (err: any) {
    return res.status(err?.statusCode || 500).json({ error: err.message || "Failed to track Shiprocket shipment" })
  }
}
