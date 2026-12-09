import { useState } from "react"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Container, Heading, Text, Button, Input, StatusBadge, Select, Table, toast, Toaster } from "@medusajs/ui"
import { ArrowPath, DocumentText, TruckFast, XMark } from "@medusajs/icons"

const DelhiveryOrderWidget = ({ data: order }: { data: any }) => {
  const meta = (order?.metadata || {}) as Record<string, any>
  const initialProvider: "delhivery" | "shiprocket" =
    meta.shipping_provider === "shiprocket" || (!meta.delhivery_waybill && meta.shiprocket_waybill)
      ? "shiprocket"
      : "delhivery"
  const [activeProvider, setActiveProvider] = useState<"delhivery" | "shiprocket">(initialProvider)
  const [waybill, setWaybill] = useState<string>(
    initialProvider === "shiprocket" ? meta.shiprocket_waybill || "" : meta.delhivery_waybill || ""
  )
  const [status, setStatus] = useState<string>(
    initialProvider === "shiprocket" ? meta.shiprocket_status || "" : meta.delhivery_status || ""
  )
  const [srShipmentId, setSrShipmentId] = useState<string>(String(meta.shiprocket_shipment_id || ""))
  const [srOrderId, setSrOrderId] = useState<string>(String(meta.shiprocket_order_id || ""))
  const [srCourier, setSrCourier] = useState<string>(meta.shiprocket_courier || "")
  const [weight, setWeight] = useState<string>("")
  const [length, setLength] = useState<string>("")
  const [breadth, setBreadth] = useState<string>("")
  const [height, setHeight] = useState<string>("")
  const [shippingMode, setShippingMode] = useState<"Express" | "Surface">("Express")
  const [loading, setLoading] = useState(false)
  const [trackingInfo, setTrackingInfo] = useState<any>(null)
  const [rates, setRates] = useState<any>(null)
  const [pickupDate, setPickupDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [pickupTime, setPickupTime] = useState("14:00:00")
  const [pickupId, setPickupId] = useState<string>(meta.delhivery_pickup_id || "")
  const [manualCourier, setManualCourier] = useState<string>(meta.manual_courier || "dtdc")
  const [manualAwb, setManualAwb] = useState<string>(meta.manual_waybill || "")
  const [manualUrl, setManualUrl] = useState<string>(meta.manual_tracking_url || "")
  const [manualNotify, setManualNotify] = useState<boolean>(true)
  const [refundAmount, setRefundAmount] = useState<string>("")
  const [refundReason, setRefundReason] = useState<string>("")
  const [refundNotify, setRefundNotify] = useState<boolean>(true)
  const [manualRefunds, setManualRefunds] = useState<any[]>(
    Array.isArray(meta.manual_refunds) ? meta.manual_refunds : []
  )

  const paymentSplitMode = meta.payment_split_mode || "prepaid"
  const advancePaid = Number(meta.advance_paid ?? (paymentSplitMode === "prepaid" ? order?.total : 0))
  const codDue = Number(meta.cod_balance_due ?? 0)
  const hasProtection = Boolean(meta.transit_protection)
  const riskLevel = meta.cod_risk_level || "LOW"
  const destPin = order?.shipping_address?.postal_code || ""
  const fulfillments: any[] = Array.isArray(order?.fulfillments) ? order.fulfillments : []
  const fStatus = String(order?.fulfillment_status || "").toLowerCase()
  const isDelivered =
    String(status || "").toLowerCase() === "delivered" ||
    fStatus === "delivered" ||
    fulfillments.some((f) => Boolean(f.delivered_at) && !f.canceled_at)
  const isShipped =
    !isDelivered &&
    (fStatus === "shipped" ||
      fStatus === "partially_shipped" ||
      fStatus === "fulfilled" ||
      fulfillments.some((f) => Boolean(f.shipped_at) && !f.canceled_at))

  const validatePackageInputs = () => {
    const w = Number(weight)
    const l = Number(length)
    const b = Number(breadth)
    const h = Number(height)
    if (!w || w <= 0 || !l || l <= 0 || !b || b <= 0 || !h || h <= 0) {
      toast.error("Please enter valid Weight (g), Length, Breadth, and Height (cm)")
      return false
    }
    return true
  }

  const handleCheckRates = async () => {
    if (!destPin) {
      toast.error("Order has no destination pincode")
      return
    }
    if (!validatePackageInputs()) return
    setLoading(true)
    try {
      const params = new URLSearchParams({
        d_pin: destPin,
        weight_grams: weight,
        length_cm: length,
        breadth_cm: breadth,
        height_cm: height,
        payment_mode: codDue > 0 ? "COD" : "Prepaid",
      })
      const resp = await fetch(`/admin/delhivery/rates?${params.toString()}`, {
        credentials: "include",
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Rate lookup failed")
      setRates(json)
    } catch (err: any) {
      toast.error(err.message || "Error fetching Delhivery rates")
    } finally {
      setLoading(false)
    }
  }

  const handleManifest = async (forceRemanifest = false, overrideMode?: "Express" | "Surface") => {
    if (isDelivered) {
      toast.error("Order is already Delivered. Cannot create a new Delhivery AWB.")
      return
    }
    if (
      isShipped &&
      !forceRemanifest &&
      !window.confirm(
        "Warning: This order is already marked as Shipped / Fulfilled. Are you sure you want to create a new Delhivery AWB?"
      )
    ) {
      return
    }
    if (!validatePackageInputs()) return
    setLoading(true)
    try {
      const resp = await fetch("/admin/delhivery/shipments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: order.id,
          weight_grams: Number(weight),
          length_cm: Number(length),
          breadth_cm: Number(breadth),
          height_cm: Number(height),
          shipping_mode: overrideMode || shippingMode,
          force_remanifest: forceRemanifest || isShipped,
        }),
      })
      const json = await resp.json()
      if (resp.status === 409 && json.requires_confirmation && !forceRemanifest) {
        setLoading(false)
        if (window.confirm(json.error || "Order is already shipped. Create another AWB anyway?")) {
          return handleManifest(true, overrideMode)
        }
        return
      }
      if (!resp.ok) throw new Error(json.error || "Failed to create shipment")
      setWaybill(json.waybill)
      setStatus(json.status || "Manifested")
      if (json.fulfillment_error) {
        toast.error(`AWB Created (${json.waybill}), but Medusa fulfillment note: ${json.fulfillment_error}`)
      } else {
        toast.success(`Delhivery AWB Created & Marked Shipped: ${json.waybill}`)
        setTimeout(() => window.location.reload(), 900)
      }
    } catch (err: any) {
      toast.error(err.message || "Error creating Delhivery shipment")
    } finally {
      setLoading(false)
    }
  }

  const handleManifestShiprocket = async (courierId?: number, forceRemanifest = false) => {
    if (isDelivered) {
      toast.error("Order is already Delivered. Cannot create a new Shiprocket AWB.")
      return
    }
    if (
      isShipped &&
      !forceRemanifest &&
      !window.confirm(
        "Warning: This order is already marked as Shipped / Fulfilled. Are you sure you want to create a new Shiprocket AWB?"
      )
    ) {
      return
    }
    if (!validatePackageInputs()) return
    setLoading(true)
    try {
      const resp = await fetch("/admin/shiprocket/shipments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: order.id,
          weight_grams: Number(weight),
          length_cm: Number(length),
          breadth_cm: Number(breadth),
          height_cm: Number(height),
          courier_id: courierId,
          force_remanifest: forceRemanifest || isShipped,
        }),
      })
      const json = await resp.json()
      if (resp.status === 409 && json.requires_confirmation && !forceRemanifest) {
        setLoading(false)
        if (window.confirm(json.error || "Order is already shipped. Create another AWB anyway?")) {
          return handleManifestShiprocket(courierId, true)
        }
        return
      }
      if (!resp.ok) throw new Error(json.error || "Failed to create Shiprocket shipment")
      setActiveProvider("shiprocket")
      setWaybill(json.waybill)
      setStatus(json.status || "AWB Assigned")
      setSrShipmentId(String(json.shipment_id || ""))
      setSrOrderId(String(json.sr_order_id || ""))
      setSrCourier(json.courier_name || "Shiprocket")
      if (json.fulfillment_error) {
        toast.error(`AWB Created (${json.waybill}), but Medusa fulfillment note: ${json.fulfillment_error}`)
      } else {
        toast.success(`Shiprocket AWB Assigned (${json.courier_name}): ${json.waybill}`)
        setTimeout(() => window.location.reload(), 900)
      }
    } catch (err: any) {
      toast.error(err.message || "Error creating Shiprocket shipment")
    } finally {
      setLoading(false)
    }
  }

  const handleSchedulePickup = async () => {
    setLoading(true)
    try {
      const resp =
        activeProvider === "shiprocket"
          ? await fetch("/admin/shiprocket/pickup", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ shipment_id: srShipmentId }),
            })
          : await fetch("/admin/delhivery/pickup", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                pickup_date: pickupDate,
                pickup_time: pickupTime,
                expected_package_count: 1,
              }),
            })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Pickup scheduling failed")
      const pid = json.pickup_id || (json.pickup_status ? "Confirmed" : "Scheduled")
      setPickupId(String(pid))
      toast.success(`${activeProvider === "shiprocket" ? "Shiprocket" : "Delhivery"} Pickup Scheduled (${pid})`)
    } catch (err: any) {
      toast.error(err.message || "Error scheduling pickup")
    } finally {
      setLoading(false)
    }
  }

  const handleDownloadLabel = async () => {
    if (!waybill) return
    setLoading(true)
    try {
      if (activeProvider === "shiprocket") {
        const resp = await fetch(`/admin/shiprocket/label?shipment_id=${encodeURIComponent(srShipmentId)}`, {
          credentials: "include",
        })
        const json = await resp.json()
        if (!resp.ok) throw new Error(json.error || "Failed to fetch Shiprocket label")
        if (json.label_url) {
          window.open(json.label_url, "_blank", "noopener,noreferrer")
          return
        }
        toast.info("Label URL not returned by Shiprocket; please check Shiprocket dashboard.")
        return
      }
      const resp = await fetch(`/admin/delhivery/label/${encodeURIComponent(waybill)}`, {
        credentials: "include",
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Failed to fetch label")

      if (json.pdf_download_link) {
        window.open(json.pdf_download_link, "_blank", "noopener,noreferrer")
      } else {
        const pkg = json.packages?.[0] || {}
        const win = window.open("", "_blank", "width=420,height=620")
        if (win) {
          win.document.write(`
            <html><body style="font-family:sans-serif;padding:20px;border:2px solid #000;max-width:380px;">
              <h2 style="margin:0 0 8px;">TAJ PETHA AGRA - DELHIVERY</h2>
              <p><strong>AWB:</strong> ${waybill}</p>
              <p><strong>Order:</strong> #${order.display_id}</p>
              <p><strong>Mode:</strong> ${paymentSplitMode.toUpperCase()} ${codDue > 0 ? `(Collect ₹${codDue})` : "(PREPAID)"}</p>
              <hr/>
              <p><strong>Ship To:</strong><br/>${pkg.name || order.shipping_address?.first_name || ""}<br/>
              ${order.shipping_address?.address_1 || ""}, ${order.shipping_address?.city || ""} - ${destPin}</p>
              <button onclick="window.print()" style="padding:8px 16px;margin-top:12px;">Print Label</button>
            </body></html>
          `)
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Error fetching label")
    } finally {
      setLoading(false)
    }
  }

  const handleTrack = async () => {
    if (!waybill) return
    setLoading(true)
    try {
      const url =
        activeProvider === "shiprocket"
          ? `/admin/shiprocket/track/${encodeURIComponent(waybill)}`
          : `/admin/delhivery/track/${encodeURIComponent(waybill)}`
      const resp = await fetch(url, { credentials: "include" })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Tracking failed")
      setTrackingInfo(json)
      if (json.status) setStatus(json.status)
    } catch (err: any) {
      toast.error(err.message || "Error tracking shipment")
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = async () => {
    if (!waybill || !window.confirm(`Cancel ${activeProvider === "shiprocket" ? "Shiprocket" : "Delhivery"} AWB ${waybill}?`)) return
    setLoading(true)
    try {
      const resp =
        activeProvider === "shiprocket"
          ? await fetch("/admin/shiprocket/cancel", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sr_order_id: srOrderId, order_id: order.id }),
            })
          : await fetch("/admin/delhivery/cancel", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ waybill, order_id: order.id }),
            })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Cancel failed")
      setStatus("Cancelled")
      toast.success(`AWB ${waybill} cancelled`)
    } catch (err: any) {
      toast.error(err.message || "Error cancelling shipment")
    } finally {
      setLoading(false)
    }
  }

  const handleManualShip = async () => {
    const cleanAwb = manualAwb.trim()
    if (!cleanAwb || cleanAwb === "#") {
      toast.error("Please enter a valid AWB / Tracking Number")
      return
    }
    setLoading(true)
    try {
      const resp = await fetch(`/admin/orders/${order.id}/manual-ship`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courier_code: manualCourier,
          tracking_number: cleanAwb,
          tracking_url: manualUrl.trim() || undefined,
          notify_customer: manualNotify,
        }),
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Failed to mark shipped")
      setManualUrl(json.tracking_url || "")
      toast.success(`Marked shipped via ${json.courier_name} (${json.tracking_number})`)
      window.location.reload()
    } catch (err: any) {
      toast.error(err.message || "Manual dispatch failed")
    } finally {
      setLoading(false)
    }
  }

  const handleRazorpayRefund = async () => {
    const amt = Number(refundAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid refund amount in ₹")
      return
    }
    if (!window.confirm(`Issue ₹${amt.toFixed(2)} refund via Razorpay now?`)) {
      return
    }
    setLoading(true)
    try {
      const resp = await fetch(`/admin/orders/${order.id}/razorpay-refund`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount_inr: amt,
          reason: refundReason.trim() || "Admin partial/goodwill refund",
          notify_customer: refundNotify,
        }),
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Razorpay refund failed")
      setManualRefunds((prev) => [
        ...prev,
        {
          refund_id: json.refund_id,
          payment_id: json.payment_id,
          amount_inr: json.amount_inr,
          reason: refundReason.trim() || "Admin partial/goodwill refund",
          created_at: new Date().toISOString(),
        },
      ])
      setRefundAmount("")
      setRefundReason("")
      toast.success(`Refunded ₹${json.amount_inr} (${json.refund_id})`)
    } catch (err: any) {
      toast.error(err.message || "Razorpay refund failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Container className="divide-y p-0">
      <Toaster position="top-right" />
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <Heading level="h2">Shipping &amp; Payment</Heading>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge color={riskLevel === "HIGH" ? "red" : riskLevel === "MEDIUM" ? "orange" : "green"}>
            {riskLevel === "HIGH" ? "High Risk" : riskLevel === "MEDIUM" ? "Medium Risk" : "Low Risk"}
          </StatusBadge>
          {hasProtection && (
            <StatusBadge color="green">Protected</StatusBadge>
          )}
          {meta.converted_to_prepaid_at && (
            <StatusBadge color="blue">Converted from COD</StatusBadge>
          )}
          {meta.whatsapp_verified_phone && (
            <StatusBadge color="green">WA OTP Verified</StatusBadge>
          )}
          {meta.cod_confirmed_whatsapp && (
            <StatusBadge color="green">COD Confirmed (WA)</StatusBadge>
          )}
          {meta.cancel_requested_whatsapp && (
            <StatusBadge color="red">Cancel Requested (WA)</StatusBadge>
          )}
          <StatusBadge color={paymentSplitMode === "prepaid" ? "green" : paymentSplitMode === "partial_50" ? "orange" : "red"}>
            {paymentSplitMode === "prepaid"
              ? "Prepaid"
              : paymentSplitMode === "partial_50"
                ? `50% Paid · COD ₹${codDue.toFixed(2)}`
                : `Full COD · ₹${codDue.toFixed(2)}`}
          </StatusBadge>
        </div>
      </div>

      <div className="divide-y text-sm">
        {destPin && (
          <div className="flex items-center justify-between px-6 py-3">
            <Text size="small" className="text-ui-fg-subtle">Destination</Text>
            <Text size="small" weight="plus">
              {[order?.shipping_address?.city, order?.shipping_address?.province, destPin].filter(Boolean).join(", ")}
            </Text>
          </div>
        )}
        <div className="flex items-center justify-between px-6 py-3">
          <Text size="small" className="text-ui-fg-subtle">Payment mode</Text>
          <Text size="small" weight="plus">
            {paymentSplitMode === "prepaid" ? "100% Prepaid" : paymentSplitMode === "partial_50" ? "50% Advance + 50% COD" : "Full COD"}
          </Text>
        </div>
        <div className="flex items-center justify-between px-6 py-3">
          <Text size="small" className="text-ui-fg-subtle">Paid online</Text>
          <Text size="small" weight="plus">₹{advancePaid.toFixed(2)}</Text>
        </div>
        <div className="flex items-center justify-between px-6 py-3">
          <Text size="small" className="text-ui-fg-subtle">COD to collect</Text>
          <Text size="small" weight="plus" className={codDue > 0 ? "text-ui-tag-orange-text" : ""}>
            ₹{codDue.toFixed(2)}
          </Text>
        </div>
      </div>

      <div className="px-6 py-4 space-y-4">

        {(!waybill || status === "Cancelled") && isDelivered ? (
          <div className="rounded-lg border border-ui-border-base bg-ui-bg-subtle p-3">
            <Text weight="plus" size="small">Order Delivered</Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              This order is marked as Delivered. Creating a new Delhivery AWB is disabled.
            </Text>
          </div>
        ) : !waybill || status === "Cancelled" ? (
          <div className="space-y-3">
            {isShipped && (
              <div className="rounded-lg border border-ui-border-base bg-ui-bg-subtle p-2.5">
                <Text size="xsmall" className="text-ui-tag-orange-text font-medium">
                  Shipment already marked as fulfilled/shipped. Manifesting will ask for confirmation before creating a replacement AWB.
                </Text>
              </div>
            )}
            <div className="grid grid-cols-5 gap-3">
              <div>
                <Text size="xsmall" className="mb-1">Weight (g)</Text>
                <Input placeholder="e.g. 500" value={weight} onChange={(e) => setWeight(e.target.value)} type="number" />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Length (cm)</Text>
                <Input placeholder="e.g. 20" value={length} onChange={(e) => setLength(e.target.value)} type="number" />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Breadth (cm)</Text>
                <Input placeholder="e.g. 15" value={breadth} onChange={(e) => setBreadth(e.target.value)} type="number" />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Height (cm)</Text>
                <Input placeholder="e.g. 10" value={height} onChange={(e) => setHeight(e.target.value)} type="number" />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Mode</Text>
                <Select value={shippingMode} onValueChange={(v) => setShippingMode(v as any)}>
                  <Select.Trigger>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="Express">
                      Express Air {rates?.express?.total_amount ? `(₹${rates.express.total_amount}${rates.express.tat_days ? ` · ${rates.express.tat_days}d` : ""})` : ""}
                    </Select.Item>
                    <Select.Item value="Surface">
                      Surface {rates?.surface?.total_amount ? `(₹${rates.surface.total_amount}${rates.surface.tat_days ? ` · ${rates.surface.tat_days}d` : ""})` : ""}
                    </Select.Item>
                  </Select.Content>
                </Select>
              </div>
            </div>

            {rates && (() => {
              const unifiedRows: {
                key: string
                provider: "Delhivery" | "Shiprocket"
                courier: string
                mode: "Air" | "Surface"
                edd: string
                etaDays: number | null
                rate: number | null
                freightCharge?: number
                codCharges?: number
                rating?: number
                onBook: () => void
              }[] = []

              const fmtDelivery = (daysNum: number | null, etdStr?: string) => {
                if (daysNum != null && Number.isFinite(daysNum) && daysNum > 0) {
                  const d = new Date()
                  d.setDate(d.getDate() + daysNum)
                  const dateLabel = etdStr
                    ? etdStr.replace(/,\s*\d{4}$/, "")
                    : d.toLocaleDateString("en-US", { month: "short", day: "2-digit" })
                  return `${daysNum} days (${dateLabel})`
                }
                return etdStr ? etdStr.replace(/,\s*\d{4}$/, "") : "—"
              }

              if (rates.express?.total_amount != null) {
                const days = Number(rates.express.tat_days)
                const etaDays = Number.isFinite(days) && days > 0 ? days : null
                unifiedRows.push({
                  key: "dlv-express",
                  provider: "Delhivery",
                  courier: "Delhivery Direct",
                  mode: "Air",
                  edd: fmtDelivery(etaDays),
                  etaDays,
                  rate: Number(rates.express.total_amount),
                  onBook: () => handleManifest(false, "Express"),
                })
              }
              if (rates.surface?.total_amount != null) {
                const days = Number(rates.surface.tat_days)
                const etaDays = Number.isFinite(days) && days > 0 ? days : null
                unifiedRows.push({
                  key: "dlv-surface",
                  provider: "Delhivery",
                  courier: "Delhivery Direct",
                  mode: "Surface",
                  edd: fmtDelivery(etaDays),
                  etaDays,
                  rate: Number(rates.surface.total_amount),
                  onBook: () => handleManifest(false, "Surface"),
                })
              }
              for (const c of rates.shiprocket?.couriers || []) {
                const days = Number(c.estimated_delivery_days)
                const etaDays = Number.isFinite(days) && days > 0 ? days : null
                unifiedRows.push({
                  key: `sr-${c.courier_company_id}`,
                  provider: "Shiprocket",
                  courier: c.courier_name,
                  mode: c.is_surface ? "Surface" : "Air",
                  edd: fmtDelivery(etaDays, c.etd),
                  etaDays,
                  rate: Number(c.rate),
                  freightCharge: Number(c.freight_charge || 0),
                  codCharges: Number(c.cod_charges || 0),
                  rating: Number(c.rating || 0),
                  onBook: () => handleManifestShiprocket(c.courier_company_id, false),
                })
              }
              unifiedRows.sort((a, b) => (a.rate ?? 999999) - (b.rate ?? 999999))
              const cheapestRate = unifiedRows[0]?.rate
              const etaCandidates = unifiedRows.map((r) => r.etaDays).filter((d): d is number => d != null)
              const fastestDays = etaCandidates.length > 0 ? Math.min(...etaCandidates) : null

              return (
                <div className="space-y-2 rounded-lg border border-ui-border-base bg-ui-bg-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Text size="xsmall" weight="plus">
                      Rates ({rates.chargeable_grams}g chargeable)
                    </Text>
                    <div className="flex items-center gap-2">
                      {rates.shiprocket?.wallet_balance != null && (
                        <StatusBadge color={Number(rates.shiprocket.wallet_balance) < 100 ? "orange" : "green"}>
                          Wallet: ₹{Number(rates.shiprocket.wallet_balance).toFixed(2)}
                        </StatusBadge>
                      )}
                      {rates.mock && <StatusBadge color="grey">Delhivery Mock</StatusBadge>}
                      {rates.shiprocket?.mock && <StatusBadge color="grey">Shiprocket Mock</StatusBadge>}
                    </div>
                  </div>

                  {unifiedRows.length > 0 && (
                    <div className="overflow-x-auto rounded-md border border-ui-border-base bg-ui-bg-base">
                      <Table>
                        <Table.Header>
                          <Table.Row>
                            <Table.HeaderCell>Provider</Table.HeaderCell>
                            <Table.HeaderCell>Courier</Table.HeaderCell>
                            <Table.HeaderCell>Mode</Table.HeaderCell>
                            <Table.HeaderCell>Est. Delivery</Table.HeaderCell>
                            <Table.HeaderCell>Rate</Table.HeaderCell>
                            <Table.HeaderCell className="text-right">Action</Table.HeaderCell>
                          </Table.Row>
                        </Table.Header>
                        <Table.Body>
                          {unifiedRows.slice(0, 12).map((row) => (
                            <Table.Row key={row.key}>
                              <Table.Cell>
                                <StatusBadge color={row.provider === "Delhivery" ? "purple" : "blue"}>
                                  {row.provider}
                                </StatusBadge>
                              </Table.Cell>
                              <Table.Cell className="font-medium">
                                {row.courier}
                                {row.rating ? <span className="ml-1.5 text-ui-fg-subtle text-xs">★ {row.rating}</span> : null}
                              </Table.Cell>
                              <Table.Cell>
                                <StatusBadge color={row.mode === "Air" ? "green" : "grey"}>{row.mode}</StatusBadge>
                              </Table.Cell>
                              <Table.Cell className="text-ui-fg-subtle">
                                <div className="flex items-center gap-1.5">
                                  <span>{row.edd}</span>
                                  {fastestDays != null && row.etaDays === fastestDays && (
                                    <StatusBadge color="blue">Fastest</StatusBadge>
                                  )}
                                </div>
                              </Table.Cell>
                              <Table.Cell className="font-semibold">
                                <div className="flex items-center gap-1.5">
                                  <span>{row.rate != null ? `₹${row.rate.toFixed(2)}` : "—"}</span>
                                  {row.rate != null && row.rate === cheapestRate && (
                                    <StatusBadge color="green">Cheapest</StatusBadge>
                                  )}
                                </div>
                                {codDue > 0 && row.codCharges && row.codCharges > 0 ? (
                                  <div className="text-[11px] font-normal text-ui-fg-subtle">
                                    Freight ₹{(row.freightCharge || 0).toFixed(0)} + COD ₹{row.codCharges.toFixed(0)}
                                  </div>
                                ) : null}
                              </Table.Cell>
                              <Table.Cell className="text-right">
                                <Button size="small" variant="secondary" disabled={loading} onClick={row.onBook}>
                                  Book
                                </Button>
                              </Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table>
                    </div>
                  )}

                  {rates.delhivery_error && (
                    <Text size="xsmall" className="text-ui-tag-red-text">
                      Delhivery rates: {rates.delhivery_error}
                    </Text>
                  )}
                  {rates.shiprocket?.error && (
                    <Text size="xsmall" className="text-ui-tag-red-text">
                      Shiprocket rates: {rates.shiprocket.error}
                    </Text>
                  )}
                </div>
              )
            })()}

            <div className="flex flex-wrap items-center gap-2">
              <Button size="small" onClick={handleCheckRates} disabled={loading} variant="secondary">
                <ArrowPath />
                Compare Rates
              </Button>
              <Button size="small" onClick={() => handleManifest(false)} disabled={loading} variant="primary">
                <TruckFast />
                {loading ? "Manifesting..." : "Create Delhivery AWB"}
              </Button>
              <Button size="small" onClick={() => handleManifestShiprocket(undefined, false)} disabled={loading} variant="secondary">
                Auto-Book Shiprocket
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
              <div>
                <Text size="small" className="text-ui-fg-subtle">
                  {activeProvider === "shiprocket" ? `Shiprocket (${srCourier || "Courier"})` : "Delhivery"} AWB
                </Text>
                <Text weight="plus" size="large">{waybill}</Text>
                <Text size="xsmall" className="text-ui-fg-subtle">Status: {status || "Manifested"}</Text>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="small" onClick={handleDownloadLabel} disabled={loading}>
                  <DocumentText />
                  Print Label
                </Button>
                <Button variant="secondary" size="small" onClick={handleTrack} disabled={loading}>
                  <ArrowPath />
                  Track
                </Button>
                <Button variant="danger" size="small" onClick={handleCancel} disabled={loading}>
                  <XMark />
                  Cancel
                </Button>
              </div>
            </div>

            {/* Inline Schedule Pickup Box */}
            <div className="flex flex-wrap items-end gap-3 rounded-lg bg-ui-bg-subtle p-3">
              <div>
                <Text size="xsmall" className="mb-1">Pickup Date</Text>
                <Input size="small" type="date" value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Pickup Time Slot</Text>
                <Select size="small" value={pickupTime} onValueChange={setPickupTime}>
                  <Select.Trigger className="min-w-[200px]">
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="10:00:00">Morning (10:00 AM – 01:00 PM)</Select.Item>
                    <Select.Item value="14:00:00">Afternoon (02:00 PM – 05:00 PM)</Select.Item>
                    <Select.Item value="17:00:00">Evening (05:00 PM – 08:00 PM)</Select.Item>
                  </Select.Content>
                </Select>
              </div>
              <Button variant="primary" size="small" onClick={handleSchedulePickup} disabled={loading}>
                {pickupId ? `Pickup Booked (${pickupId})` : "Schedule Rider Pickup"}
              </Button>
            </div>

            {trackingInfo && (
              <div className="rounded-lg bg-ui-bg-subtle p-3 space-y-2">
                <Text weight="plus" size="small">
                  Latest Scan: {trackingInfo.status} ({trackingInfo.status_location || "N/A"})
                </Text>
                {(trackingInfo.scans || []).slice(0, 5).map((s: any, idx: number) => (
                  <div key={idx} className="text-xs flex justify-between border-t pt-1">
                    <span>{s.scan_status} — {s.location}</span>
                    <span className="text-ui-fg-subtle">{s.time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Manual Courier Dispatch (DTDC / BlueDart / Other) */}
        <div className="px-6 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Text weight="plus" size="small">Manual Courier Dispatch (DTDC / Other)</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                Sets the real courier name &amp; tracking link in customer email &amp; WhatsApp
              </Text>
            </div>
            {meta.manual_courier_name && (
              <StatusBadge color="blue">
                {meta.manual_courier_name} · {meta.manual_waybill}
              </StatusBadge>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">Courier Partner</Text>
              <Select value={manualCourier} onValueChange={setManualCourier}>
                <Select.Trigger>
                  <Select.Value placeholder="Select courier" />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="dtdc">DTDC Express Air</Select.Item>
                  <Select.Item value="delhivery">Delhivery Air</Select.Item>
                  <Select.Item value="bluedart">BlueDart Express</Select.Item>
                  <Select.Item value="indiapost">India Post Speed Post</Select.Item>
                  <Select.Item value="shiprocket">Shiprocket Express</Select.Item>
                  <Select.Item value="xpressbees">Xpressbees</Select.Item>
                  <Select.Item value="other">Other Courier</Select.Item>
                </Select.Content>
              </Select>
            </div>
            <div>
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">AWB / Tracking Number</Text>
              <Input
                placeholder="e.g. 7D146342958"
                value={manualAwb}
                onChange={(e) => setManualAwb(e.target.value)}
              />
            </div>
            <div>
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">Tracking URL (Optional)</Text>
              <Input
                placeholder="Auto AfterShip link if blank"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="small"
                onClick={handleManualShip}
                disabled={loading || isDelivered}
              >
                Mark Shipped &amp; Notify
              </Button>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-ui-fg-subtle cursor-pointer">
            <input
              type="checkbox"
              checked={manualNotify}
              onChange={(e) => setManualNotify(e.target.checked)}
            />
            Send dispatch email &amp; WhatsApp notification to customer
          </label>
        </div>

        {/* Direct Razorpay Partial / Goodwill Refund */}
        <div className="px-6 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Text weight="plus" size="small">Razorpay Partial / Goodwill Refund</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                Refunds directly via Razorpay API (works even when Medusa pending balance is ≥ 0)
              </Text>
            </div>
            {manualRefunds.length > 0 && (
              <StatusBadge color="orange">
                {manualRefunds.length} Refund(s) · ₹{manualRefunds.reduce((s, r) => s + Number(r.amount_inr || 0), 0).toFixed(2)}
              </StatusBadge>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">Refund Amount (₹ INR)</Text>
              <Input
                type="number"
                min="1"
                step="0.01"
                placeholder="e.g. 700"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
            </div>
            <div>
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">Reason / Note</Text>
              <Input
                placeholder="e.g. Partial goodwill refund"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </div>
            <div>
              <Button
                variant="secondary"
                size="small"
                onClick={handleRazorpayRefund}
                disabled={loading}
              >
                Issue Razorpay Refund
              </Button>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-ui-fg-subtle cursor-pointer">
            <input
              type="checkbox"
              checked={refundNotify}
              onChange={(e) => setRefundNotify(e.target.checked)}
            />
            Send refund confirmation email to customer
          </label>
          {manualRefunds.length > 0 && (
            <div className="rounded-lg bg-ui-bg-subtle p-3 space-y-1">
              {manualRefunds.map((r: any, idx: number) => (
                <div key={idx} className="text-xs flex flex-wrap justify-between gap-2 border-t first:border-t-0 pt-1 first:pt-0">
                  <span>
                    <strong>₹{Number(r.amount_inr || 0).toFixed(2)}</strong> · {r.refund_id} · {r.reason}
                  </span>
                  <span className="text-ui-fg-subtle">
                    {r.created_at ? new Date(r.created_at).toLocaleString("en-IN") : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {Array.isArray(meta.whatsapp_logs) && meta.whatsapp_logs.length > 0 && (
          <div className="px-6 py-4 space-y-2">
            <Text weight="plus" size="small">WhatsApp Activity Log</Text>
            <div className="rounded-lg bg-ui-bg-subtle p-3 space-y-1.5">
              {meta.whatsapp_logs.slice(0, 8).map((log: any, idx: number) => (
                <div key={idx} className="text-xs flex flex-wrap items-center justify-between gap-2 border-t first:border-t-0 pt-1 first:pt-0">
                  <span>
                    <strong className="uppercase">{log.type}</strong> · {log.detail}
                  </span>
                  <span className="text-ui-fg-subtle">
                    {log.status} · {log.at ? new Date(log.at).toLocaleString("en-IN") : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "order.details.after",
})

export default DelhiveryOrderWidget
