import { Metadata } from "next"
import { Suspense } from "react"
import TrackOrderClient from "@modules/order/components/track-order-client"
import { getRegion } from "@lib/data/regions"
import { listProducts } from "@lib/data/products"
import { buildAlternates } from "@lib/seo"

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ countryCode: string }>
}): Promise<Metadata> {
  const { countryCode } = await params
  const isIntl = String(countryCode || "in").toLowerCase() !== "in"
  const description = isIntl
    ? "Track your Taj Petha international Air Express shipment in real time."
    : "Check real-time courier updates, estimated delivery date, or switch COD to Prepaid before dispatch."
  return {
    title: "Track Your Taj Petha Order | Live Status & Delivery",
    description,
    openGraph: {
      title: "Track Your Taj Petha Order | Live Status & Delivery",
      description,
      url: `https://tajpetha.in/${countryCode}/track-order`,
      siteName: "Taj Petha Agra",
      type: "website",
      images: [
        {
          url: "https://tajpetha.in/opengraph-image.jpg",
          width: 1200,
          height: 630,
          alt: "Taj Petha Agra — Authentic Fresh Sweets",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Track Your Taj Petha Order | Live Status & Delivery",
      description,
      images: ["https://tajpetha.in/opengraph-image.jpg"],
    },
    alternates: buildAlternates(countryCode, "/track-order"),
  }
}

export default async function TrackOrderPage({
  params,
}: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await params
  const region = await getRegion(countryCode)
  let recommendedProducts: any[] = []
  try {
    const { response } = await listProducts({
      regionId: region.id,
      queryParams: { limit: 12 },
    })
    recommendedProducts = response.products || []
  } catch {
    recommendedProducts = []
  }

  return (
    <Suspense
      fallback={
        <div className="bg-[#FAF8F5] min-h-[75vh] py-16 text-center text-sm text-slate-500">
          Loading order tracker...
        </div>
      }
    >
      <TrackOrderClient recommendedProducts={recommendedProducts} region={region as any} />
    </Suspense>
  )
}
