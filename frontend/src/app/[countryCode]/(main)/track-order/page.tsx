import { Metadata } from "next"
import { Suspense } from "react"
import TrackOrderClient from "@modules/order/components/track-order-client"

export const metadata: Metadata = {
  title: "Track Your Order | Taj Petha",
  description:
    "Check live shipment status, courier tracking link, and estimated delivery date for your Taj Petha order using your email or phone number.",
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
