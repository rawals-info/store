"use client"

import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { formatCurrencyAmount } from "@lib/util/money"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ProductPreview from "@modules/products/components/product-preview"
import { HttpTypes } from "@medusajs/types"
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  Star,
  Truck,
  AlertCircle,
  Sparkles,
} from "lucide-react"

interface TrackingScan {
  scan_status?: string
  location?: string
  time?: string
  instructions?: string
}

interface PrepaidOffer {
  eligible: boolean
  payable_now: number
  cod_fee_saved: number
  prepaid_discount: number
  total_savings: number
  discount_percent: number
}

interface OrderPricing {
  subtotal: number
  shipping_label?: string
  shipping_total: number
  cod_fee: number
  discount_total: number
  discounts?: Array<{ code: string; amount: number }>
  total: number
  online_paid: number
  cod_due: number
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
  pricing?: OrderPricing
  prepaid_offer?: PrepaidOffer | null
  converted_to_prepaid?: boolean
  currency_code: string
  items: Array<{
    id: string
    title: string
    product_handle?: string | null
    variant_title?: string
    quantity: number
    unit_price?: number
    thumbnail?: string
  }>
  tracking: {
    provider: string | null
    courier_name: string | null
    waybill: string | null
    tracking_url: string | null
    delivered_at?: string | null
    shipped_at?: string | null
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

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false)
    if ((window as any).Razorpay) return resolve(true)
    const script = document.createElement("script")
    script.src = "https://checkout.razorpay.com/v1/checkout.js"
    script.onload = () => resolve(true)
    script.onerror = () => resolve(false)
    document.body.appendChild(script)
  })
}

export default function TrackOrderClient({
  recommendedProducts = [],
  region,
}: {
  recommendedProducts?: HttpTypes.StoreProduct[]
  region?: HttpTypes.StoreRegion
}) {
  const searchParams = useSearchParams()
  const initialContact = searchParams?.get("contact") || ""

  const [contact, setContact] = useState(initialContact)
  const [loading, setLoading] = useState(false)
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [orders, setOrders] = useState<TrackedOrder[] | null>(null)

  // Exclude items already present in the customer's tracked orders so we showcase new varieties
  const filteredRecommendations = useMemo(() => {
    if (!recommendedProducts.length) return []
    const orderedHandles = new Set<string>()
    const orderedTitles = new Set<string>()
    for (const ord of orders || []) {
      for (const it of ord.items || []) {
        if (it.product_handle) orderedHandles.add(it.product_handle.toLowerCase())
        if (it.title) orderedTitles.add(it.title.toLowerCase())
      }
    }
    const fresh = recommendedProducts.filter((p) => {
      const h = (p.handle || "").toLowerCase()
      const t = (p.title || "").toLowerCase()
      return !orderedHandles.has(h) && !orderedTitles.has(t)
    })
    return (fresh.length >= 2 ? fresh : recommendedProducts).slice(0, 4)
  }, [recommendedProducts, orders])

  const baseUrl = (
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  ).replace(/\/+$/, "")
  const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

  const lookupOrders = async (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) {
      setError("Please enter the email address or mobile number used at checkout.")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `${baseUrl}/store/track-order?contact=${encodeURIComponent(trimmed)}`,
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
    setSuccessMsg(null)
    lookupOrders(contact)
  }

  const handlePayOnlineNow = async (order: TrackedOrder) => {
    setPayingOrderId(order.id)
    setError(null)
    setSuccessMsg(null)
    try {
      const loaded = await loadRazorpayScript()
      if (!loaded) {
        throw new Error("Could not load payment gateway. Please try again.")
      }

      const initRes = await fetch(`${baseUrl}/store/track-order/convert-prepaid`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(pubKey ? { "x-publishable-api-key": pubKey } : {}),
        },
        body: JSON.stringify({ order_id: order.id, contact: contact.trim() }),
      })
      const initData = await initRes.json()
      if (!initRes.ok) {
        throw new Error(initData?.error || "Unable to initiate online payment.")
      }

      const RazorpayCtor = (window as any).Razorpay
      const rzp = new RazorpayCtor({
        key: initData.key_id,
        amount: initData.amount_paise,
        currency: "INR",
        name: "Taj Petha Agra",
        description: `Order #${order.display_id} (Prepaid Savings)`,
        order_id: initData.razorpay_order_id,
        theme: { color: "#0F172A" },
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch(
              `${baseUrl}/store/track-order/verify-prepaid`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(pubKey ? { "x-publishable-api-key": pubKey } : {}),
                },
                body: JSON.stringify({
                  order_id: order.id,
                  contact: contact.trim(),
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              }
            )
            const verifyData = await verifyRes.json()
            if (!verifyRes.ok) {
              setError(verifyData?.error || "Payment verification failed.")
            } else {
              setSuccessMsg(
                `Order #${order.display_id} is now Paid Online! You saved ₹${Math.round(
                  initData.total_savings || 0
                )} and nothing is due on delivery.`
              )
              await lookupOrders(contact)
            }
          } catch {
            setError("Payment completed, but status refresh failed. Please reload.")
          } finally {
            setPayingOrderId(null)
          }
        },
        modal: {
          ondismiss: () => setPayingOrderId(null),
        },
      })
      rzp.open()
    } catch (err: any) {
      setError(err?.message || "Could not start online payment.")
      setPayingOrderId(null)
    }
  }

  const hasResults = Boolean(orders && orders.length > 0)

  return (
    <div className="bg-[#FAF8F5] min-h-[82vh] pt-32 sm:pt-40 pb-16 font-jakarta">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="inline-block text-[11px] font-bold uppercase tracking-[0.18em] text-[#B45309]">
            Order Status &amp; Delivery
          </span>
          <h1 className="font-cormorant text-3xl sm:text-4xl font-bold text-slate-900">
            Track Your Order
          </h1>
          <p className="text-sm text-slate-600">
            Enter your email or 10-digit phone number from checkout to view live courier updates.
          </p>
        </div>

        <div className={hasResults ? "grid grid-cols-1 lg:grid-cols-12 gap-8 items-start" : "space-y-10"}>
          {/* Left / Main Column: Lookup + Order Cards */}
          <div className={hasResults ? "lg:col-span-7 space-y-6" : "max-w-2xl mx-auto space-y-6"}>

        {/* Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-amber-200/80 p-3 sm:p-3.5 shadow-2xs flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Email or 10-digit mobile number"
              className="w-full pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 bg-[#FAF8F5]/70 border border-slate-200 rounded-xl focus:outline-none focus:border-amber-500 focus:bg-white transition-colors"
              aria-label="Email or mobile number"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shrink-0"
          >
            {loading ? "Checking..." : "Check Status"}
          </button>
        </form>

        {/* Success Banner */}
        {successMsg && (
          <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-4 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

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
            <h2 className="text-base font-bold text-slate-900">No matching orders found</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              No orders matched <span className="font-semibold text-slate-800">{contact}</span>. Please check the email or mobile number you entered at checkout.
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
              const offer = order.prepaid_offer

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden"
                >
                  {/* Top Header */}
                  <div className="px-5 sm:px-6 py-4 bg-[#FAF8F5]/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                        #{order.display_id}
                      </span>
                      <span className="text-xs text-slate-500">
                        Ordered {formatDate(order.created_at)}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        isCanceled
                          ? "bg-red-50 text-red-700 border border-red-200"
                          : isDelivered
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-900 border border-amber-200"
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
                            <div key={s.step} className="space-y-1.5">
                              <div
                                className={`h-1.5 rounded-full ${
                                  done ? "bg-emerald-600" : "bg-slate-200"
                                }`}
                              />
                              <div
                                className={`text-[10px] sm:text-[11px] leading-tight font-semibold ${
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
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{isCanceled ? "Order Status" : isDelivered ? "Delivered" : "Estimated Delivery"}</span>
                        </div>
                        <div className={`text-sm font-bold ${isCanceled ? "text-rose-700" : "text-slate-900"}`}>
                          {isCanceled
                            ? "Canceled"
                            : isDelivered
                            ? formatDate(order.tracking.delivered_at) || "Delivered"
                            : eddDisplay || "3–6 Business Days"}
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <Truck className="w-3.5 h-3.5" />
                          <span>{isCanceled ? "Dispatch & Refund" : "Courier & AWB"}</span>
                        </div>
                        {isCanceled ? (
                          <div className="text-xs font-medium text-slate-600">
                            No shipment scheduled. Any eligible refund is processed per policy.
                          </div>
                        ) : order.tracking.waybill ? (
                          <div className="space-y-0.5">
                            <div className="text-sm font-bold text-slate-900 leading-tight">
                              {order.tracking.courier_name}
                            </div>
                            <div className="text-xs font-mono text-slate-600 break-all">
                              {order.tracking.waybill}
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs font-medium text-slate-600">
                            Freshly packing in Agra. AWB will be emailed on dispatch.
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>{isCanceled ? "Destination" : "Delivering To"}</span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 leading-snug break-words">
                          {order.destination || "India"}
                        </div>
                      </div>
                    </div>

                    {/* Items List with Product Images */}
                    {order.items.length > 0 && (
                      <div className="border-t border-slate-100 pt-4 space-y-3">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Items in Your Box
                        </div>
                        <div className="divide-y divide-slate-100">
                          {order.items.map((item) => (
                            <div
                              key={item.id}
                              className="py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {item.thumbnail ? (
                                  <img
                                    src={item.thumbnail}
                                    alt={item.title}
                                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-[#FAF8F5]"
                                  />
                                ) : (
                                  <div className="w-12 h-12 rounded-xl border border-slate-200 bg-[#FAF8F5] flex items-center justify-center shrink-0">
                                    <Package className="w-5 h-5 text-slate-400" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900 truncate">
                                    {item.title}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    Qty {item.quantity}
                                    {item.variant_title &&
                                    item.variant_title !== "Default variant"
                                      ? ` · ${item.variant_title}`
                                      : ""}
                                  </div>
                                </div>
                              </div>
                              {Number(item.unit_price || 0) > 0 && (
                                <div className="text-sm font-semibold text-slate-800 font-mono shrink-0">
                                  &#8377;
                                  {Math.round(
                                    Number(item.unit_price) * Number(item.quantity || 1)
                                  ).toLocaleString("en-IN")}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Order Billing Summary Table */}
                    {order.pricing && (
                      <div className="border-t border-slate-100 pt-4">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                          Payment Summary
                        </div>
                        <div className="rounded-xl border border-slate-200/80 bg-[#FAF8F5]/50 divide-y divide-slate-200/70 text-xs">
                          <div className="px-4 py-2.5 flex items-center justify-between text-slate-600">
                            <span>Items Subtotal</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {formatCurrencyAmount(order.pricing.subtotal, order.currency_code || "inr")}
                            </span>
                          </div>
                          <div className="px-4 py-2.5 flex items-center justify-between text-slate-600">
                            <span>{order.pricing.shipping_label || "Shipping"}</span>
                            <span className="font-mono font-semibold text-emerald-700">
                              {order.pricing.shipping_total > 0
                                ? formatCurrencyAmount(order.pricing.shipping_total, order.currency_code || "inr")
                                : "FREE"}
                            </span>
                          </div>
                          {order.pricing.cod_fee > 0 && (
                            <div className="px-4 py-2.5 flex items-center justify-between text-amber-800">
                              <span>COD Handling Fee</span>
                              <span className="font-mono font-semibold">
                                +{formatCurrencyAmount(order.pricing.cod_fee, order.currency_code || "inr")}
                              </span>
                            </div>
                          )}
                          {order.pricing.discounts && order.pricing.discounts.length > 0 ? (
                            order.pricing.discounts.map((d) => (
                              <div
                                key={d.code}
                                className="px-4 py-2.5 flex items-center justify-between text-emerald-700"
                              >
                                <span>
                                  {d.code === "ROUND_OFF"
                                    ? "Round-Off Adjustment"
                                    : d.code === "PREPAID5"
                                    ? "5% Prepaid Discount (PREPAID5)"
                                    : `Coupon (${d.code})`}
                                </span>
                                <span className="font-mono font-semibold">
                                  -{formatCurrencyAmount(d.amount, order.currency_code || "inr")}
                                </span>
                              </div>
                            ))
                          ) : (
                            order.pricing.discount_total > 0 && (
                              <div className="px-4 py-2.5 flex items-center justify-between text-emerald-700">
                                <span>Discount Applied</span>
                                <span className="font-mono font-semibold">
                                  -{formatCurrencyAmount(order.pricing.discount_total, order.currency_code || "inr")}
                                </span>
                              </div>
                            )
                          )}
                          <div className="px-4 py-3 flex items-center justify-between bg-white font-bold text-sm text-slate-900">
                            <span>Order Total</span>
                            <span className="font-mono">
                              {formatCurrencyAmount(order.pricing.total, order.currency_code || "inr")}
                            </span>
                          </div>
                          <div className="px-4 py-2.5 flex items-center justify-between bg-white/60">
                            <span className="text-slate-600">
                              {order.pricing.cod_due > 0 ? "Payable on Delivery (COD)" : "Payment Status"}
                            </span>
                            {order.pricing.cod_due > 0 ? (
                              <span className="font-mono font-bold text-amber-800">
                                {formatCurrencyAmount(order.pricing.cod_due, order.currency_code || "inr")}
                              </span>
                            ) : (
                              <span className="font-bold text-emerald-700">
                                Paid Online ({formatCurrencyAmount(0, order.currency_code || "inr")} Due)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Pay Online Before Dispatch & Save Comparison Table */}
                    {offer?.eligible && (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 sm:p-5 space-y-4">
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 uppercase tracking-wider">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Save &#8377;{offer.total_savings.toLocaleString("en-IN")} by Paying Online Before Dispatch</span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Switch from Cash on Delivery to Prepaid right now for priority dispatch and instant savings.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="rounded-xl bg-white border border-slate-200 p-3.5 flex items-center justify-between">
                            <div>
                              <div className="text-slate-500 font-medium">Current COD</div>
                              <div className="text-[11px] text-amber-800">Includes COD fee</div>
                            </div>
                            <div className="text-base font-bold font-mono text-slate-700 line-through">
                              &#8377;{Math.round(order.cod_balance_due).toLocaleString("en-IN")}
                            </div>
                          </div>

                          <div className="rounded-xl bg-white border-2 border-emerald-500 p-3.5 flex items-center justify-between">
                            <div>
                              <div className="text-emerald-800 font-bold">Pay Online Now</div>
                              <div className="text-[11px] text-emerald-700">
                                {offer.cod_fee_saved > 0 ? `₹${offer.cod_fee_saved} fee waived` : ""}
                                {offer.cod_fee_saved > 0 && offer.prepaid_discount > 0 ? " + " : ""}
                                {offer.prepaid_discount > 0 ? `${offer.discount_percent}% off` : ""}
                              </div>
                            </div>
                            <div className="text-base font-bold font-mono text-emerald-700">
                              &#8377;{offer.payable_now.toLocaleString("en-IN")}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handlePayOnlineNow(order)}
                          disabled={payingOrderId === order.id}
                          className="w-full sm:w-auto px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {payingOrderId === order.id
                              ? "Opening Payment..."
                              : `Pay ₹${offer.payable_now.toLocaleString("en-IN")} Online & Save ₹${offer.total_savings}`}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* Direct Courier Tracking Link */}
                    {order.tracking.tracking_url && (
                      <div className="border-t border-slate-100 pt-4 flex justify-end">
                        <a
                          href={order.tracking.tracking_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                        >
                          <span>Track on {order.tracking.provider || "Courier"}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}

                    {/* Delivered Review & Reorder Card */}
                    {isDelivered && (
                      <div className="rounded-xl bg-gradient-to-br from-emerald-50 to-amber-50/70 border border-emerald-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            <span>Delivered Fresh from Agra</span>
                          </div>
                          <h3 className="font-cormorant text-lg sm:text-xl font-bold text-slate-900">
                            Enjoyed your sweets? Leave a quick review!
                          </h3>
                          <p className="text-xs text-slate-600">
                            Share your feedback &amp; use <span className="font-mono font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">SWEET20</span> + 5% extra Prepaid OFF on your next box.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {order.items[0]?.product_handle ? (
                            <LocalizedClientLink
                              href={`/products/${order.items[0].product_handle}#reviews`}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
                            >
                              <Star className="w-3.5 h-3.5" />
                              <span>Rate Order</span>
                            </LocalizedClientLink>
                          ) : null}
                          <LocalizedClientLink
                            href="/products"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-amber-300 text-slate-800 text-xs font-bold transition-colors"
                          >
                            <span>Order More</span>
                          </LocalizedClientLink>
                        </div>
                      </div>
                    )}

                    {/* Courier Scan History */}
                    {order.tracking.scans.length > 0 && (
                      <div className="border-t border-slate-100 pt-4 space-y-2.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Courier Updates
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
                                      ({scan.location})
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
                  </div>
                </div>
              )
            })}
          </div>
        )}
          </div>

          {/* Right Sidebar (when results shown) OR Full-Width Showcase (before search) */}
          <aside className={hasResults ? "lg:col-span-5 space-y-5" : "space-y-6"}>
            {filteredRecommendations.length > 0 && region && (
              <div className="bg-white rounded-2xl border border-amber-200/70 p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-amber-700">
                      <Sparkles className="w-3 h-3" />
                      {hasResults ? "Try Something New Next" : "Fresh From Agra"}
                    </span>
                    <h2 className="font-cormorant text-xl font-bold text-slate-900 leading-tight mt-0.5">
                      {hasResults
                        ? "Other Specialties You Haven't Tried"
                        : "Customer Favourites"}
                    </h2>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-900 shrink-0">
                    20% OFF · SWEET20
                  </span>
                </div>

                <div className={hasResults ? "grid grid-cols-2 gap-2.5 sm:gap-3" : "grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4"}>
                  {filteredRecommendations.map((product) => (
                    <ProductPreview key={product.id} product={product} region={region} />
                  ))}
                </div>

                <LocalizedClientLink
                  href="/products"
                  className="block w-full text-center py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider transition-colors"
                >
                  Browse All Agra Sweets &amp; Namkeen &rarr;
                </LocalizedClientLink>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
              <div className="flex items-center gap-2 text-slate-900">
                <Mail className="w-4 h-4 text-amber-700 shrink-0" />
                <h3 className="text-sm font-bold">Need Help With This Order?</h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                For delivery assistance, address updates, or refund inquiries, email us with your Order ID at{" "}
                <a href="mailto:support@tajpetha.in" className="font-bold text-amber-800 hover:underline">
                  support@tajpetha.in
                </a>
                .
              </p>
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                <strong>Storage Tip:</strong> Refrigerate syrup/paan varieties after opening; keep dry white petha in an airtight jar.
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
