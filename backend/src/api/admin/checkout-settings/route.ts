import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  getAuditLogs,
  getCheckoutSettings,
  updateCheckoutSettings,
} from "../../../util/checkout-settings"
import { syncLiveUsdInrSettings } from "../../../util/international-shipping"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const [rawSettings, logs] = await Promise.all([
      getCheckoutSettings(req.scope),
      getAuditLogs(req.scope),
    ])
    const settings = await syncLiveUsdInrSettings(req.scope, rawSettings)
    return res.status(200).json({ settings, logs })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to load settings" })
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const body = (req.body || {}) as Record<string, any>
    const updated = await updateCheckoutSettings(req.scope, body)
    const logs = await getAuditLogs(req.scope)
    return res.status(200).json({ settings: updated, logs })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to update settings" })
  }
}
