import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { estimateDelhiveryRates } from "../../../util/delhivery"
import { getShiprocketRates } from "../../../util/shiprocket"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const rawPin = String(req.query?.pin || "").replace(/\D/g, "").slice(0, 6)
  if (rawPin.length !== 6) {
    return res.status(400).json({ error: "Please enter a valid 6-digit pincode" })
  }

  try {
    const timeout = <T,>(p: Promise<T>, ms: number) =>
      Promise.race<T>([
        p,
        new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)),
      ])

    const [dlvSettled, srSettled] = await Promise.allSettled([
      timeout(
        estimateDelhiveryRates({
          destinationPin: rawPin,
          weightGrams: 500,
          lengthCm: 20,
          breadthCm: 15,
          heightCm: 10,
          paymentMode: "Prepaid",
        }),
        4500
      ),
      timeout(
        getShiprocketRates({
          deliveryPin: rawPin,
          weightGrams: 500,
          lengthCm: 20,
          breadthCm: 15,
          heightCm: 10,
          cod: false,
        }),
        4500
      ),
    ])

    const candidates: { days: number; etd?: string; carrier: string }[] = []

    if (dlvSettled.status === "fulfilled") {
      const tat = Number(dlvSettled.value?.express?.tat_days)
      if (Number.isFinite(tat) && tat > 0) {
        candidates.push({ days: tat, carrier: "Delhivery Air" })
      }
    }

    if (srSettled.status === "fulfilled") {
      for (const c of srSettled.value?.couriers || []) {
        const d = Number(c.estimated_delivery_days)
        if (Number.isFinite(d) && d > 0) {
          candidates.push({ days: d, etd: c.etd, carrier: c.courier_name })
        }
      }
    }

    candidates.sort((a, b) => a.days - b.days)
    const fastest = candidates[0] || { days: 3, carrier: "Air Express" }

    const etaDate = new Date()
    etaDate.setDate(etaDate.getDate() + fastest.days)
    const dateLabel = fastest.etd
      ? fastest.etd.replace(/,\s*\d{4}$/, "")
      : etaDate.toLocaleDateString("en-US", { month: "short", day: "2-digit" })

    return res.status(200).json({
      pin: rawPin,
      serviceable: true,
      fastest_days: fastest.days,
      eta_date: dateLabel,
      carrier: fastest.carrier,
      cod_available: true,
    })
  } catch {
    return res.status(200).json({
      pin: rawPin,
      serviceable: true,
      fastest_days: 3,
      eta_date: null,
      carrier: "Air Express",
      cod_available: true,
    })
  }
}
