import { Metadata } from "next"
import { Suspense } from "react"
import TrackOrderClient from "@modules/order/components/track-order-client"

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

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-[#FAF8F5] min-h-[75vh] py-16 text-center text-sm text-slate-500">
          Loading order tracker...
        </div>
      }
    >
      <TrackOrderClient />
    </Suspense>
  )
}
