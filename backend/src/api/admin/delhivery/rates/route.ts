import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { estimateDelhiveryRates } from "../../../../util/delhivery"
import { getShiprocketRates, getShiprocketWalletBalance } from "../../../../util/shiprocket"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const {
    d_pin = "",
    weight_grams = "500",
    length_cm = "20",
    breadth_cm = "15",
    height_cm = "10",
    payment_mode = "Prepaid",
  } = (req.query || {}) as Record<string, string>

  const cleanPin = d_pin.replace(/\D/g, "").slice(0, 6)
  if (!cleanPin || cleanPin.length !== 6) {
    return res.status(400).json({ error: "Valid 6-digit destination pincode (d_pin) is required" })
  }

  const weightGrams = Number(weight_grams) || 500
  const lengthCm = Number(length_cm) || 20
  const breadthCm = Number(breadth_cm) || 15
  const heightCm = Number(height_cm) || 10
  const isCod = payment_mode === "COD"

  try {
    const [dlvSettled, srSettled, srWalletSettled] = await Promise.allSettled([
      estimateDelhiveryRates({
        destinationPin: cleanPin,
        weightGrams,
        lengthCm,
        breadthCm,
        heightCm,
        paymentMode: isCod ? "COD" : "Prepaid",
      }),
      getShiprocketRates({
        deliveryPin: cleanPin,
        weightGrams,
        lengthCm,
        breadthCm,
        heightCm,
        cod: isCod,
      }),
      getShiprocketWalletBalance(),
    ])

    if (dlvSettled.status === "rejected" && srSettled.status === "rejected") {
      return res.status(500).json({
        error: dlvSettled.reason?.message || srSettled.reason?.message || "Failed to fetch shipping rates",
      })
    }

    const dlvData = dlvSettled.status === "fulfilled" ? dlvSettled.value : { express: null, surface: null, chargeable_grams: weightGrams, mock: false }
    const srWallet = srWalletSettled.status === "fulfilled" ? srWalletSettled.value : null
    const srData =
      srSettled.status === "fulfilled"
        ? { ...srSettled.value, wallet_balance: srWallet }
        : { couriers: [], mock: false, wallet_balance: srWallet, error: srSettled.reason?.message || "Shiprocket rates unavailable" }

    return res.status(200).json({
      ...dlvData,
      delhivery_error: dlvSettled.status === "rejected" ? dlvSettled.reason?.message : undefined,
      shiprocket: srData,
    })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to estimate shipping rates" })
  }
}
