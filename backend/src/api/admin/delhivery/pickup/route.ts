import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestDelhiveryPickup } from "../../../../util/delhivery"
import { appendAuditLog } from "../../../../util/checkout-settings"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { pickup_date, pickup_time, expected_package_count, pickup_location } = (req.body || {}) as any

  if (!pickup_date || !pickup_time || !expected_package_count) {
    return res.status(400).json({
      error: "pickup_date (YYYY-MM-DD), pickup_time (HH:MM:SS), and expected_package_count are required",
    })
  }

  try {
    const result = await requestDelhiveryPickup({
      pickupDate: pickup_date,
      pickupTime: pickup_time,
      expectedPackageCount: Number(expected_package_count),
      pickupLocation: pickup_location,
    })
    await appendAuditLog(req.scope, {
      category: "delhivery",
      action: "Pickup Scheduled",
      status: "success",
      detail: `Date: ${pickup_date} ${pickup_time}, Packages: ${expected_package_count}`,
    })
    return res.status(200).json(result)
  } catch (err: any) {
    await appendAuditLog(req.scope, {
      category: "delhivery",
      action: "Pickup Schedule Failed",
      status: "error",
      detail: `${pickup_date} ${pickup_time}: ${err.message || "Unknown error"}`,
    }).catch(() => {})
    const status = err?.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500
    return res.status(status).json({ error: err.message || "Failed to schedule Delhivery pickup" })
  }
}
