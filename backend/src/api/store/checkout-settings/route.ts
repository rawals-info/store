import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getCheckoutSettings } from "../../../util/checkout-settings"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const s = await getCheckoutSettings(req.scope)
    return res.status(200).json({
      prepaid_enabled: s.prepaid_enabled,
      prepaid_discount_percent: s.prepaid_discount_percent,
      partial_cod_enabled: s.partial_cod_enabled,
      full_cod_enabled: s.full_cod_enabled,
      cod_fee_amount: s.cod_fee_amount,
      transit_protection_enabled: s.transit_protection_enabled,
      transit_protection_percent: s.transit_protection_percent,
      announcement_enabled: s.announcement_enabled,
      announcement_text: s.announcement_text,
      free_shipping_threshold_inr: Number(process.env.FREE_SHIPPING_THRESHOLD || 500),
      intl_free_shipping_threshold_usd: s.intl_free_shipping_threshold_usd,
    })
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to load checkout settings" })
  }
}
