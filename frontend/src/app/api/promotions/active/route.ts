import { NextResponse } from "next/server"
import { getActivePromotion } from "@lib/data/promotions"
import { getCheckoutSettings } from "@lib/data/cart"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const [promotion, settings] = await Promise.all([
      getActivePromotion(),
      getCheckoutSettings().catch(() => null),
    ])
    const rawIntl = Number((settings as any)?.intl_free_shipping_threshold_usd)
    const intlFreeShippingThresholdUsd = rawIntl > 0 ? rawIntl : 499
    return NextResponse.json(
      { promotion, intlFreeShippingThresholdUsd },
      {
        headers: {
          "Cache-Control": "public, s-maxage=43200, stale-while-revalidate=86400",
        },
      }
    )
  } catch (error) {
    console.error("[GET /api/promotions/active] Error:", error)
    return NextResponse.json({ promotion: null, intlFreeShippingThresholdUsd: 499 })
  }
}
