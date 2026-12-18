import { useEffect, useState } from "react"
import { defineRouteConfig } from "@medusajs/admin-sdk"
import { TruckFast } from "@medusajs/icons"
import { Container, Heading, Text, Button, Input, StatusBadge, Table, Switch, Textarea, Select, toast, Toaster } from "@medusajs/ui"

const DelhiveryOperationsPage = () => {
  const [activeTab, setActiveTab] = useState<"dispatch" | "controls" | "logs">("dispatch")
  const [orders, setOrders] = useState<any[]>([])
  const [logs, setLogs] = useState<any[]>([])
  const [settings, setSettings] = useState<any>(null)
  const [editingFxRate, setEditingFxRate] = useState(false)
  const [loading, setLoading] = useState(false)

  const [pickupDate, setPickupDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [pickupTime, setPickupTime] = useState("14:00:00")
  const [packageCount, setPackageCount] = useState("5")
  const [warehouseName, setWarehouseName] = useState("")

  const loadAll = async () => {
    setLoading(true)
    try {
      const [ordersRes, settingsRes] = await Promise.all([
        fetch("/admin/delhivery/shipments", { credentials: "include" }),
        fetch("/admin/checkout-settings", { credentials: "include" }),
      ])
      if (ordersRes.ok) {
        const oj = await ordersRes.json()
        if (oj.orders) setOrders(oj.orders)
      }
      if (settingsRes.ok) {
        const sj = await settingsRes.json()
        if (sj.settings) setSettings(sj.settings)
        if (sj.logs) setLogs(sj.logs)
      }
    } catch {
      toast.error("Failed to load Delhivery console data")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleSchedulePickup = async () => {
    setLoading(true)
    try {
      const resp = await fetch("/admin/delhivery/pickup", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickup_date: pickupDate,
          pickup_time: pickupTime,
          expected_package_count: Number(packageCount) || 1,
          pickup_location: warehouseName || undefined,
        }),
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Pickup scheduling failed")
      toast.success(`Pickup scheduled! ID: ${json.pickup_id || "Confirmed"}`)
      await loadAll()
    } catch (err: any) {
      toast.error(err.message || "Error scheduling pickup")
    } finally {
      setLoading(false)
    }
  }

  const handleQuickManifest = async (orderId: string) => {
    setLoading(true)
    try {
      const resp = await fetch("/admin/delhivery/shipments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: orderId }),
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Manifest failed")
      toast.success(`Manifested AWB: ${json.waybill}`)
      await loadAll()
    } catch (err: any) {
      toast.error(err.message || "Manifest error")
    } finally {
      setLoading(false)
    }
  }

  const handleSaveSettings = async () => {
    if (!settings) return
    setLoading(true)
    try {
      const resp = await fetch("/admin/checkout-settings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error || "Save failed")
      if (json.settings) setSettings(json.settings)
      if (json.logs) setLogs(json.logs)
      setEditingFxRate(false)
      toast.success("Storefront Checkout & COD Controls saved live!")
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 p-4">
      <Toaster position="top-right" />

      {/* Header & Tabs */}
      <Container className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Heading level="h1">Dispatch &amp; COD</Heading>
          <div className="flex items-center gap-2">
            <Button
              variant={activeTab === "dispatch" ? "primary" : "secondary"}
              size="small"
              onClick={() => setActiveTab("dispatch")}
            >
              Dispatch
            </Button>
            <Button
              variant={activeTab === "controls" ? "primary" : "secondary"}
              size="small"
              onClick={() => setActiveTab("controls")}
            >
              Settings
            </Button>
            <Button
              variant={activeTab === "logs" ? "primary" : "secondary"}
              size="small"
              onClick={() => setActiveTab("logs")}
            >
              Audit Logs ({logs.length})
            </Button>
            <Button variant="secondary" size="small" onClick={loadAll} disabled={loading}>
              Refresh
            </Button>
          </div>
        </div>
      </Container>

      {/* TAB 1: DISPATCH & PICKUP */}
      {activeTab === "dispatch" && (
        <>
          <Container className="p-6 space-y-3">
            <Heading level="h2">Schedule Pickup</Heading>
            <div className="grid grid-cols-5 gap-3 items-end rounded-lg bg-ui-bg-subtle p-4">
              <div>
                <Text size="xsmall" className="mb-1">Pickup Date</Text>
                <Input size="small" type="date" value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Pickup Time Slot</Text>
                <Select size="small" value={pickupTime} onValueChange={setPickupTime}>
                  <Select.Trigger>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="10:00:00">Morning (10:00 AM – 01:00 PM)</Select.Item>
                    <Select.Item value="14:00:00">Afternoon (02:00 PM – 05:00 PM)</Select.Item>
                    <Select.Item value="17:00:00">Evening (05:00 PM – 08:00 PM)</Select.Item>
                  </Select.Content>
                </Select>
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Package Count</Text>
                <Input size="small" type="number" value={packageCount} onChange={(e) => setPackageCount(e.target.value)} />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Warehouse (Optional)</Text>
                <Input
                  size="small"
                  placeholder="Default Delhivery Warehouse"
                  value={warehouseName}
                  onChange={(e) => setWarehouseName(e.target.value)}
                />
              </div>
              <Button size="small" onClick={handleSchedulePickup} disabled={loading} variant="primary">
                Schedule Pickup
              </Button>
            </div>
          </Container>

          <Container className="p-0 overflow-hidden">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Order</Table.HeaderCell>
                  <Table.HeaderCell>Customer &amp; Pin</Table.HeaderCell>
                  <Table.HeaderCell>Payment Split</Table.HeaderCell>
                  <Table.HeaderCell>COD Risk</Table.HeaderCell>
                  <Table.HeaderCell>Protection</Table.HeaderCell>
                  <Table.HeaderCell>Delhivery AWB</Table.HeaderCell>
                  <Table.HeaderCell>Action</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {orders.map((order: any) => {
                  const meta = order.metadata || {}
                  const mode = meta.payment_split_mode || "prepaid"
                  const codDue = Number(meta.cod_balance_due || 0)
                  const waybill = meta.delhivery_waybill
                  const risk = meta.cod_risk_level || "LOW"
                  return (
                    <Table.Row key={order.id}>
                      <Table.Cell>#{order.display_id}</Table.Cell>
                      <Table.Cell>
                        {order.shipping_address?.first_name || order.email} · {order.shipping_address?.postal_code || "—"}
                      </Table.Cell>
                      <Table.Cell>
                        <StatusBadge color={mode === "prepaid" ? "green" : mode === "partial_50" ? "orange" : "red"}>
                          {mode === "prepaid"
                            ? "Prepaid"
                            : mode === "partial_50"
                            ? `50% Paid (COD ₹${codDue.toFixed(2)})`
                            : `Full COD (₹${codDue.toFixed(2)})`}
                        </StatusBadge>
                      </Table.Cell>
                      <Table.Cell>
                        <StatusBadge color={risk === "HIGH" ? "red" : risk === "MEDIUM" ? "orange" : "green"}>
                          {risk}
                        </StatusBadge>
                      </Table.Cell>
                      <Table.Cell>
                        {meta.transit_protection ? <StatusBadge color="green">Protected</StatusBadge> : "—"}
                      </Table.Cell>
                      <Table.Cell>{waybill || "Not Manifested"}</Table.Cell>
                      <Table.Cell>
                        {!waybill ? (
                          <Button size="small" onClick={() => handleQuickManifest(order.id)} disabled={loading}>
                            Create AWB
                          </Button>
                        ) : (
                          <a
                            href={`/app/orders/${order.id}`}
                            className="text-xs font-medium text-ui-fg-interactive underline"
                          >
                            Manage in Order
                          </a>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table>
          </Container>
        </>
      )}

      {/* TAB 2: LIVE COD, DISCOUNT & BANNER CONTROLS */}
      {activeTab === "controls" && settings && (
        <Container className="p-6 space-y-6">
          <Heading level="h2">Live Storefront Payment, Fraud &amp; Banner Controls</Heading>

          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-4 rounded-lg border p-4">
              <Heading level="h3">Payment Methods &amp; Fees</Heading>

              <div className="flex items-center justify-between">
                <div>
                  <Text weight="plus">Enable 50% Advance + 50% COD</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">Recommended middle option (₹0 fee)</Text>
                </div>
                <Switch
                  checked={settings.partial_cod_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, partial_cod_enabled: v })}
                />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <Text weight="plus">Enable 100% Full COD</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">Turn off instantly during peak rush</Text>
                </div>
                <Switch
                  checked={settings.full_cod_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, full_cod_enabled: v })}
                />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <Text weight="plus">Enable 2% Transit Protection</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">Optional checkout protection toggle</Text>
                </div>
                <Switch
                  checked={settings.transit_protection_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, transit_protection_enabled: v })}
                />
              </div>

              <div className="grid grid-cols-3 gap-3 pt-2">
                <div>
                  <Text size="xsmall" className="mb-1">Prepaid Bonus (%)</Text>
                  <Input
                    type="number"
                    value={settings.prepaid_discount_percent}
                    onChange={(e) => setSettings({ ...settings, prepaid_discount_percent: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Text size="xsmall" className="mb-1">Full COD Fee (₹)</Text>
                  <Input
                    type="number"
                    value={settings.cod_fee_amount}
                    onChange={(e) => setSettings({ ...settings, cod_fee_amount: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Text size="xsmall" className="mb-1">Protection (%)</Text>
                  <Input
                    type="number"
                    value={settings.transit_protection_percent}
                    onChange={(e) => setSettings({ ...settings, transit_protection_percent: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-lg border p-4">
              <Heading level="h3">COD Fraud Shield &amp; Announcement Banner</Heading>

              <div className="flex items-center justify-between">
                <div>
                  <Text weight="plus">Auto-Block High-Risk Full COD</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Blocks Full COD for repeat RTO/canceled phones or dummy numbers
                  </Text>
                </div>
                <Switch
                  checked={settings.cod_risk_auto_block}
                  onCheckedChange={(v) => setSettings({ ...settings, cod_risk_auto_block: v })}
                />
              </div>

              <div>
                <Text size="xsmall" className="mb-1">Blocked COD Phone Numbers (comma-separated)</Text>
                <Textarea
                  placeholder="9876543210, 9123456789"
                  value={settings.blocked_phones}
                  onChange={(e) => setSettings({ ...settings, blocked_phones: e.target.value })}
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <div>
                  <Text weight="plus">Show COD Announcement Banner</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">Top marquee banner on storefront</Text>
                </div>
                <Switch
                  checked={settings.announcement_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, announcement_enabled: v })}
                />
              </div>

              <div>
                <Text size="xsmall" className="mb-1">Announcement Banner Text</Text>
                <Input
                  value={settings.announcement_text}
                  onChange={(e) => setSettings({ ...settings, announcement_text: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-4 rounded-lg border p-4 md:col-span-2">
              <Heading level="h3">International Shipping &amp; Hidden Markup Controls</Heading>

              <div className="flex items-center justify-between">
                <div>
                  <Text weight="plus">Enable International Checkout</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Master switch for /us, /gb, /sg, /ae, /ca, /au live ShiprocketX quotes
                  </Text>
                </div>
                <Switch
                  checked={Boolean(settings.intl_enabled)}
                  onCheckedChange={(v) => setSettings({ ...settings, intl_enabled: v })}
                />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <Text size="xsmall" className="mb-1">Hidden Markup (%)</Text>
                  <Input
                    type="number"
                    value={settings.intl_shipping_markup_percent ?? 20}
                    onChange={(e) =>
                      setSettings({ ...settings, intl_shipping_markup_percent: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <Text size="xsmall" className="mb-1">Box Tare Weight (g)</Text>
                  <Input
                    type="number"
                    value={settings.intl_tare_weight_grams ?? 250}
                    onChange={(e) =>
                      setSettings({ ...settings, intl_tare_weight_grams: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <Text size="xsmall" className="mb-1">Free Shipping Over ($ USD)</Text>
                  <Input
                    type="number"
                    value={settings.intl_free_shipping_threshold_usd ?? 499}
                    onChange={(e) =>
                      setSettings({ ...settings, intl_free_shipping_threshold_usd: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <Text size="xsmall">USD → INR Rate (Shipping Only)</Text>
                    <button
                      type="button"
                      onClick={() => setEditingFxRate((v) => !v)}
                      title="Temporarily edit exchange rate until next live sync"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-ui-fg-interactive hover:underline cursor-pointer"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                      {editingFxRate ? "Lock" : "Temp Edit"}
                    </button>
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    disabled={!editingFxRate}
                    value={settings.intl_usd_inr_rate ?? 85}
                    onChange={(e) =>
                      setSettings({ ...settings, intl_usd_inr_rate: Number(e.target.value) })
                    }
                  />
                  {editingFxRate && (
                    <Text size="xsmall" className="text-amber-700 mt-1">
                      Temporary override: this value will be used until the next live API sync runs, which will replace it with the live rate.
                    </Text>
                  )}
                  <div className="mt-1.5 space-y-0.5 text-[11px] text-ui-fg-subtle">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge
                        color={
                          settings.intl_fx_sync?.status === "failed"
                            ? "red"
                            : settings.intl_fx_sync?.is_manual_override || settings.intl_fx_sync?.status === "manual"
                            ? "orange"
                            : "green"
                        }
                      >
                        {settings.intl_fx_sync?.status === "failed"
                          ? "Sync Failed (Retry 1h)"
                          : settings.intl_fx_sync?.is_manual_override || settings.intl_fx_sync?.status === "manual"
                          ? "Temp Override"
                          : "Live Daily Sync"}
                      </StatusBadge>
                      {settings.intl_fx_sync?.raw_rate && (
                        <span>
                          Live: ₹{settings.intl_fx_sync.raw_rate} (2% buffer → ₹{settings.intl_fx_sync.effective_rate})
                        </span>
                      )}
                    </div>
                    {settings.intl_fx_sync?.last_success_at && (
                      <div>
                        Last updated: {new Date(settings.intl_fx_sync.last_success_at).toLocaleString()}
                      </div>
                    )}
                    {settings.intl_fx_sync?.status === "failed" && settings.intl_fx_sync?.last_attempt_at && (
                      <div className="text-red-600">
                        Failed at {new Date(settings.intl_fx_sync.last_attempt_at).toLocaleString()}
                        {settings.intl_fx_sync?.error ? ` (${settings.intl_fx_sync.error})` : ""} — using previous rate.
                      </div>
                    )}
                    {settings.intl_fx_sync?.next_sync_at && (
                      <div>
                        Next {settings.intl_fx_sync?.status === "failed" ? "retry" : "sync"}:{" "}
                        {new Date(settings.intl_fx_sync.next_sync_at).toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <Button onClick={handleSaveSettings} disabled={loading} variant="primary">
            {loading ? "Saving..." : "Save Live Storefront Controls"}
          </Button>
        </Container>
      )}

      {/* TAB 3: AUDIT & TRACEABILITY LOGS */}
      {activeTab === "logs" && (
        <Container className="p-0 overflow-hidden">
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Timestamp</Table.HeaderCell>
                <Table.HeaderCell>Category</Table.HeaderCell>
                <Table.HeaderCell>Action</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
                <Table.HeaderCell>Order / AWB</Table.HeaderCell>
                <Table.HeaderCell>Details</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {logs.length === 0 ? (
                <Table.Row>
                  <td colSpan={6} className="text-center py-6 text-ui-fg-subtle">
                    No audit events recorded yet.
                  </td>
                </Table.Row>
              ) : (
                logs.map((log: any) => (
                  <Table.Row key={log.id}>
                    <Table.Cell className="text-xs">{new Date(log.timestamp).toLocaleString("en-IN")}</Table.Cell>
                    <Table.Cell><StatusBadge color="grey">{log.category}</StatusBadge></Table.Cell>
                    <Table.Cell className="font-medium">{log.action}</Table.Cell>
                    <Table.Cell>
                      <StatusBadge color={log.status === "error" ? "red" : log.status === "warning" ? "orange" : "green"}>
                        {log.status}
                      </StatusBadge>
                    </Table.Cell>
                    <Table.Cell className="text-xs">
                      {log.waybill || log.order_id || "—"}
                    </Table.Cell>
                    <Table.Cell className="text-xs">{log.detail}</Table.Cell>
                  </Table.Row>
                ))
              )}
            </Table.Body>
          </Table>
        </Container>
      )}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Delhivery & COD",
  icon: TruckFast,
})

export default DelhiveryOperationsPage
