export function computeMilestone(params: {
  orderStatus: string
  fulfillmentStatus: string
  waybill: string
  courierStatus: string
  shippedAt?: string | Date | null
  deliveredAt?: string | Date | null
}): { step: number; label: string } {
  const os = String(params.orderStatus || "").toLowerCase()
  const fs = String(params.fulfillmentStatus || "").toLowerCase()
  const cs = String(params.courierStatus || "").toLowerCase()

  if (os === "canceled") return { step: 0, label: "Canceled" }
  if (Boolean(params.deliveredAt) || fs === "delivered" || cs === "delivered") {
    return { step: 5, label: "Delivered" }
  }
  if (cs.includes("out for delivery") || cs === "ofd" || cs.includes("out_for_delivery")) {
    return { step: 4, label: "Out for Delivery" }
  }
  if (
    Boolean(params.shippedAt) ||
    cs.includes("transit") ||
    cs.includes("dispatched") ||
    cs.includes("reached") ||
    cs.includes("picked") ||
    fs === "shipped" ||
    fs === "partially_shipped"
  ) {
    return { step: 3, label: "In Transit" }
  }
  if (params.waybill || fs === "fulfilled") {
    return { step: 2, label: "Packed & AWB Booked" }
  }
  return { step: 1, label: "Order Confirmed" }
}
