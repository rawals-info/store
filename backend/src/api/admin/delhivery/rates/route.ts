import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { estimateDelhiveryRates } from "../../../../util/delhivery"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const {
    d_pin = "",
    weight_grams = "500",
    length_cm = "20",
    breadth_cm = "15",
    height_cm = "10",
    payment_mode = "Prepaid",
  } = (req.query || {}) as Record<string, string>

  if (!d_pin || d_pin.replace(/\D/g, "").length !== 6) {
    return res.status(400).json({ error: "Valid 6-digit destination pincode (d_pin) is required" })
  }

  try {
    const result = await estimateDelhiveryRates({
      destinationPin: d_pin.replace(/\D/g, "").slice(0, 6),
      weightGrams: Number(weight_grams) || 500,
      lengthCm: Number(length_cm) || 20,
      breadthCm: Number(breadth_cm) || 15,
      heightCm: Number(height_cm) || 10,
      paymentMode: payment_mode === "COD" ? "COD" : "Prepaid",
    })
    return res.status(200).json(result)
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to estimate Delhivery rates" })
  }
}
