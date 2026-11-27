import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { trackDelhiveryShipment } from "../../../../../util/delhivery"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { waybill } = req.params
  if (!waybill) {
    return res.status(400).json({ error: "Missing waybill parameter" })
  }

  try {
    const result = await trackDelhiveryShipment(waybill)
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to track Delhivery shipment" })
  }
}
