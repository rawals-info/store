import { Metadata } from "next"
import { Suspense } from "react"
import TrackOrderClient from "@modules/order/components/track-order-client"
import { getIndiaRegion } from "@lib/constants/india-region"
import { listProducts } from "@lib/data/products"

export const revalidate = 3600

export const metadata: Metadata = {
  title: "Track Your Taj Petha Order | Live Status & Delivery",
  description:
    "Check real-time courier updates, estimated delivery date, or switch COD to Prepaid before dispatch.",
  openGraph: {
    title: "Track Your Taj Petha Order | Live Status & Delivery",
    description:
      "Check real-time courier updates, estimated delivery date, or switch COD to Prepaid before dispatch.",
    url: "https://tajpetha.in/in/track-order",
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
    description:
      "Check real-time courier updates, estimated delivery date, or switch COD to Prepaid before dispatch.",
    images: ["https://tajpetha.in/opengraph-image.jpg"],
  },
}

export default async function TrackOrderPage() {
  const region = await getIndiaRegion()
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
