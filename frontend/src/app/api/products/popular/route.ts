import { NextResponse } from "next/server"
import { listProducts } from "@lib/data/products"
import { getProductPrice } from "@lib/util/get-product-price"
import { formatCurrencyAmount } from "@lib/util/money"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const limit = Number(searchParams.get("limit") || 6)
    const countryCode = (searchParams.get("countryCode") || "in").toLowerCase()
    const isIntl = countryCode !== "in"

    const { response } = await listProducts({
      queryParams: { limit },
      countryCode,
    })

    const rawProducts = isIntl
      ? (response?.products || []).filter(
          (p: any) =>
            p?.metadata?.international_eligible === true ||
            String(p?.metadata?.international_eligible).toLowerCase() === "true"
        )
      : (response?.products || [])

    const products = rawProducts.map((prod) => {
      const { cheapestPrice, cheapestVariant } = getProductPrice({ product: prod })
      const priceNum = cheapestPrice?.calculated_price_number || Number(cheapestVariant?.calculated_price?.calculated_amount || 0)
      const currencyCode = cheapestPrice?.currency_code || (isIntl ? "usd" : "inr")

      return {
        id: prod.id,
        title: prod.title,
        handle: prod.handle,
        thumbnail: prod.thumbnail,
        price: priceNum,
        currencyCode,
        priceFormatted: priceNum > 0 ? formatCurrencyAmount(priceNum, currencyCode) : "",
        variantId: cheapestVariant?.id || prod.variants?.[0]?.id,
        description: prod.description || "",
      }
    })

    return NextResponse.json(
      { products },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=7200",
        },
      }
    )
  } catch (error) {
    console.error("[GET /api/products/popular] Error:", error)
    return NextResponse.json({ products: [] })
  }
}
