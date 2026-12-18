import { NextRequest, NextResponse } from "next/server"
import { listProducts } from "@lib/data/products"
import { getActivePromotion } from "@lib/data/promotions"
import { isIntlCountry, isIntlEligibleProduct } from "@lib/constants/region-copy"

export const revalidate = 3600

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

function stripMarkdown(md: string): string {
  return md
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export async function GET(req: NextRequest) {
  try {
    const reqCountry = req.nextUrl.searchParams.get("country")?.trim().toLowerCase() || "in"
    const isIntl = isIntlCountry(reqCountry)
    const feedCurrency = isIntl ? "USD" : "INR"
    const feedShipCountry = isIntl ? reqCountry.toUpperCase() : "IN"

    const [{ response }, activePromo] = await Promise.all([
      listProducts({ countryCode: reqCountry, queryParams: { limit: 100 } }),
      getActivePromotion().catch(() => null),
    ])

    const products = (response?.products || []).filter((p) => {
      if (!p.handle || p.handle === "test" || p.title?.toLowerCase().includes("test")) return false
      if (isIntl && !isIntlEligibleProduct(p)) return false
      return true
    })

    const promoPct = activePromo?.discountPercent ? Number(activePromo.discountPercent) : 0
    const itemsXml: string[] = []

    for (const p of products) {
      const link = `https://tajpetha.in/${reqCountry}/products/${p.handle}`
      const rawImg = p.thumbnail || p.images?.[0]?.url || "https://tajpetha.in/hero_image.webp"
      const imageLink = rawImg.startsWith("http") ? rawImg : `https://tajpetha.in${rawImg.startsWith("/") ? "" : "/"}${rawImg}`
      const desc = stripMarkdown((p.metadata as any)?.seo_description || p.description || `Authentic ${p.title} handcrafted fresh daily in Agra.`).slice(0, 4900)
      const category = p.categories?.[0]?.name || "Indian Sweets & Snacks"

      for (const v of p.variants || []) {
        const calcPrice = Number(v.calculated_price?.original_amount ?? v.calculated_price?.calculated_amount ?? 0)
        if (!calcPrice || calcPrice <= 0) continue

        const salePrice = promoPct > 0 ? Number((calcPrice * (1 - promoPct / 100)).toFixed(2)) : calcPrice
        const effectivePrice = Math.min(calcPrice, salePrice)
        const shippingCost = isIntl
          ? (effectivePrice >= 499 ? "0.00 USD" : "39.00 USD")
          : (effectivePrice >= 500 ? "0.00 INR" : "59.00 INR")
        const variantLabel = v.title && v.title !== "Default variant" ? ` - ${v.title}` : ""
        const itemTitle = ((p.metadata as any)?.seo_title ? `${p.title}${variantLabel}` : `${p.title}${variantLabel} - Fresh Agra Sweet`).slice(0, 150)

        itemsXml.push(`    <item>
      <g:id>${escapeXml(v.sku || v.id)}</g:id>
      <g:item_group_id>${escapeXml(p.id)}</g:item_group_id>
      <g:title>${escapeXml(itemTitle)}</g:title>
      <g:description>${escapeXml(desc)}</g:description>
      <g:link>${escapeXml(link)}</g:link>
      <g:image_link>${escapeXml(imageLink)}</g:image_link>
      <g:availability>in_stock</g:availability>
      <g:condition>new</g:condition>
      <g:brand>Taj Petha</g:brand>
      <g:price>${calcPrice.toFixed(2)} ${feedCurrency}</g:price>${
        promoPct > 0 && salePrice < calcPrice
          ? `\n      <g:sale_price>${salePrice.toFixed(2)} ${feedCurrency}</g:sale_price>`
          : ""
      }
      <g:product_type>${escapeXml(`Food, Beverages & Tobacco > Food Items > Confectionery > ${category}`)}</g:product_type>
      <g:shipping>
        <g:country>${feedShipCountry}</g:country>
        <g:service>${isIntl ? "Air Express" : "Express Air"}</g:service>
        <g:price>${shippingCost}</g:price>
      </g:shipping>
      <g:identifier_exists>no</g:identifier_exists>
    </item>`)
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>Taj Petha Agra - Authentic Sweets &amp; Namkeen</title>
    <link>https://tajpetha.in/${reqCountry}</link>
    <description>${isIntl ? "Fresh handcrafted Agra Petha, Kesar Petha, Dalmoth &amp; Namkeen flown worldwide via Air Express." : "Fresh handcrafted Agra Petha, Kesar Petha, Dalmoth &amp; Namkeen delivered across India."}</description>
${itemsXml.join("\n")}
  </channel>
</rss>`

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to generate merchant feed" }, { status: 500 })
  }
}
