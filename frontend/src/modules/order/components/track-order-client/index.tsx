"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Package,
  Search,
  Truck,
  AlertCircle,
} from "lucide-react"

interface TrackingScan {
  scan_status?: string
  location?: string
  time?: string
  instructions?: string
}

interface TrackedOrder {
  id: string
  display_id: number
  created_at: string
  status: string
  fulfillment_status: string
  milestone: { step: number; label: string }
  destination: string
  payment_mode: string
  cod_balance_due: number
  total: number
  currency_code: string
  items: Array<{
    id: string
    title: string
    variant_title?: string
    quantity: number
    thumbnail?: string
  }>
  tracking: {
    provider: string | null
    courier_name: string | null
    waybill: string | null
    tracking_url: string | null
    status_text: string
    last_location: string | null
    estimated_delivery: string | null
    estimated_delivery_fallback: string | null
    scans: TrackingScan[]
  }
}

const STEPS = [
  { step: 1, label: "Confirmed" },
  { step: 2, label: "Packed" },
  { step: 3, label: "In Transit" },
  { step: 4, label: "Out for Delivery" },
  { step: 5, label: "Delivered" },
]

function formatDate(val?: string | null): string {
  if (!val) return ""
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return val
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function formatScanTime(val?: string): string {
  if (!val) return ""
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return val
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export default function TrackOrderClient() {
  const searchParams = useSearchParams()
  const initialContact = searchParams?.get("contact") || ""

  const [contact, setContact] = useState(initialContact)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [orders, setOrders] = useState<TrackedOrder[] | null>(null)

  const lookupOrders = async (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) {
      setError("Please enter the email address or mobile number used for your order.")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const baseUrl =
        process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
      const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
      const res = await fetch(
        `${baseUrl.replace(/\/+$/, "")}/store/track-order?contact=${encodeURIComponent(trimmed)}`,
        {
          headers: pubKey ? { "x-publishable-api-key": pubKey } : {},
          cache: "no-store",
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error || "Could not look up orders. Please check your input.")
        setOrders(null)
      } else {
        setOrders(Array.isArray(data?.orders) ? data.orders : [])
      }
    } catch {
      setError("Network error while checking order status. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (initialContact) {
      lookupOrders(initialContact)
    }
  }, [initialContact])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    lookupOrders(contact)
  }

  return (
    <div className="bg-[#FAF8F5] min-h-[75vh] py-10 sm:py-16 font-jakarta">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Header */}
        <div className="text-center space-y-2.5">
          <span className="inline-block text-[11px] font-bold uppercase tracking-[0.18em] text-[#B45309]">
            Live Shipment Status
          </span>
          <h1 className="font-cormorant text-3xl sm:text-4xl font-bold text-slate-900">
            Track Your Order
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Enter the email address or 10-digit mobile number you used at checkout. No order number required.
          </p>
        </div>

        {/* Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-amber-200/80 p-3 sm:p-4 shadow-2xs flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Email (e.g. name@gmail.com) or Mobile (e.g. 9876543210)"
              className="w-full pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 bg-[#FAF8F5]/60 border border-slate-200 rounded-xl focus:outline-none focus:border-amber-500 focus:bg-white transition-colors"
              aria-label="Email or mobile number"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shrink-0"
          >
            {loading ? "Checking..." : "Track Order"}
          </button>
        </form>

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Empty State */}
        {orders && orders.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
            <Package className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">No orders found</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              We couldn&apos;t find an order matching <span className="font-semibold text-slate-800">{contact}</span>. Double-check the email or phone number used during checkout.
            </p>
          </div>
        )}

        {/* Matched Orders */}
        {orders && orders.length > 0 && (
          <div className="space-y-6">
            {orders.map((order) => {
              const eddDisplay =
                formatDate(order.tracking.estimated_delivery) ||
                order.tracking.estimated_delivery_fallback
              const isCanceled = order.milestone.step === 0
              const isDelivered = order.milestone.step === 5

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden"
                >
                  {/* Top Summary Bar */}
                  <div className="px-5 sm:px-6 py-4 bg-[#FAF8F5]/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                        Order #{order.display_id}
                      </span>
                      <span className="text-xs text-slate-500">
                        Placed {formatDate(order.created_at)}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        isCanceled
                          ? "bg-red-50 text-red-700 border border-red-200"
                          : isDelivered
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {isDelivered ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Truck className="w-3.5 h-3.5" />
                      )}
                      {order.tracking.status_text || order.milestone.label}
                    </span>
                  </div>

                  <div className="p-5 sm:p-6 space-y-6">
                    {/* 5-Step Progress */}
                    {!isCanceled && (
                      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                        {STEPS.map((s) => {
                          const done = order.milestone.step >= s.step
                          const current = order.milestone.step === s.step
                          return (
                            <div key={s.step} className="space-y-2">
                              <div
                                className={`h-1.5 rounded-full transition-colors ${
                                  done ? "bg-emerald-600" : "bg-slate-200"
                                }`}
                              />
                              <div
                                className={`text-[11px] leading-tight font-semibold ${
                                  current
                                    ? "text-slate-900"
                                    : done
                                    ? "text-emerald-700"
                                    : "text-slate-400"
                                }`}
                              >
                                {s.label}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {/* Key Details Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{isDelivered ? "Status" : "Est. Delivery"}</span>
                        </div>
                        <div className="text-sm font-bold text-slate-900">
                          {isDelivered
                            ? "Delivered"
                            : eddDisplay || "3–5 Business Days"}
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <Truck className="w-3.5 h-3.5" />
                          <span>Courier &amp; AWB</span>
                        </div>
                        {order.tracking.waybill ? (
                          <div className="text-sm font-bold text-slate-900 font-mono truncate">
                            {order.tracking.courier_name} · {order.tracking.waybill}
                          </div>
                        ) : (
                          <div className="text-xs font-medium text-slate-600">
                            Preparing in Agra — AWB emailed on dispatch
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Destination</span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {order.destination || "India"}
                        </div>
                      </div>
                    </div>

                    {/* Direct Courier Link + Payment */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-slate-600">
                        Total:{" "}
                        <span className="font-bold text-slate-900 font-mono">
                          &#8377;{Math.round(order.total).toLocaleString("en-IN")}
                        </span>
                        {order.cod_balance_due > 0 ? (
                          <span className="ml-2 text-amber-800 font-semibold">
                            (COD due on delivery: &#8377;
                            {Math.round(order.cod_balance_due).toLocaleString("en-IN")})
                          </span>
                        ) : (
                          <span className="ml-2 text-emerald-700 font-semibold">
                            (Paid Online)
                          </span>
                        )}
                      </div>

                      {order.tracking.tracking_url && (
                        <a
                          href={order.tracking.tracking_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                        >
                          <span>Track on {order.tracking.provider || "Courier"}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    {/* Courier Scan History */}
                    {order.tracking.scans.length > 0 && (
                      <div className="border-t border-slate-100 pt-4 space-y-2.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Recent Courier Updates
                        </div>
                        <div className="space-y-2">
                          {order.tracking.scans.slice(0, 4).map((scan, idx) => (
                            <div
                              key={idx}
                              className="flex items-start justify-between gap-3 text-xs"
                            >
                              <div className="flex items-start gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                    idx === 0 ? "bg-emerald-600" : "bg-slate-300"
                                  }`}
                                />
                                <div>
                                  <span className="font-semibold text-slate-800">
                                    {scan.scan_status || "Update"}
                                  </span>
                                  {scan.location && (
                                    <span className="text-slate-500">
                                      {" "}
                                      — {scan.location}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="text-slate-400 shrink-0 font-mono text-[11px]">
                                {formatScanTime(scan.time)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Items */}
                    {order.items.length > 0 && (
                      <div className="border-t border-slate-100 pt-4 flex flex-wrap gap-2">
                        {order.items.map((item) => (
                          <span
                            key={item.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FAF8F5] border border-amber-200/60 text-xs text-slate-700"
                          >
                            <span className="font-bold text-slate-900">
                              {item.quantity}×
                            </span>
                            <span>{item.title}</span>
                            {item.variant_title &&
                              item.variant_title !== "Default variant" && (
                                <span className="text-slate-500">
                                  ({item.variant_title})
                                </span>
                              )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
