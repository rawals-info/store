import React, { useEffect, useState } from "react"
import { defineRouteConfig } from "@medusajs/admin-sdk"
import { TruckFast } from "@medusajs/icons"
import { Container, Heading, Text, Button, Input, Badge, Table, Switch, Textarea, Select } from "@medusajs/ui"
import { toast, Toaster } from "react-hot-toast"

const DelhiveryOperationsPage = () => {
  const [activeTab, setActiveTab] = useState<"dispatch" | "controls" | "logs">("dispatch")
  const [orders, setOrders] = useState<any[]>([])
  const [logs, setLogs] = useState<any[]>([])
  const [settings, setSettings] = useState<any>(null)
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
      <Container className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Heading level="h1">Delhivery Dispatch, COD Risk &amp; Storefront Console</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Manifest AWBs, schedule pickups, toggle COD/discounts live, and inspect full audit logs
            </Text>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={activeTab === "dispatch" ? "primary" : "secondary"}
              size="small"
              onClick={() => setActiveTab("dispatch")}
            >
              Dispatch &amp; Pickups
            </Button>
            <Button
              variant={activeTab === "controls" ? "primary" : "secondary"}
              size="small"
              onClick={() => setActiveTab("controls")}
            >
              COD &amp; Banner Controls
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
            <Heading level="h2">Schedule Delhivery Warehouse Pickup</Heading>
            <div className="grid grid-cols-5 gap-3 items-end rounded-lg bg-ui-bg-subtle p-4">
              <div>
                <Text size="xsmall" className="mb-1">Pickup Date</Text>
                <Input type="date" value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Pickup Time Slot</Text>
                <Select value={pickupTime} onValueChange={setPickupTime}>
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
                <Input type="number" value={packageCount} onChange={(e) => setPackageCount(e.target.value)} />
              </div>
              <div>
                <Text size="xsmall" className="mb-1">Warehouse (Optional)</Text>
                <Input
                  placeholder="Default Delhivery Warehouse"
                  value={warehouseName}
                  onChange={(e) => setWarehouseName(e.target.value)}
                />
              </div>
              <Button onClick={handleSchedulePickup} disabled={loading} variant="primary">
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
                        <Badge color={mode === "prepaid" ? "green" : mode === "partial_50" ? "orange" : "red"}>
                          {mode === "prepaid"
                            ? "Prepaid"
                            : mode === "partial_50"
                            ? `50% Paid (COD ₹${codDue})`
                            : `Full COD (₹${codDue})`}
                        </Badge>
                      </Table.Cell>
                      <Table.Cell>
                        <Badge color={risk === "HIGH" ? "red" : risk === "MEDIUM" ? "orange" : "green"}>
                          {risk}
                        </Badge>
                      </Table.Cell>
                      <Table.Cell>
                        {meta.transit_protection ? <Badge color="green">Protected</Badge> : "—"}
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
                    <Table.Cell><Badge color="grey">{log.category}</Badge></Table.Cell>
                    <Table.Cell className="font-medium">{log.action}</Table.Cell>
                    <Table.Cell>
                      <Badge color={log.status === "error" ? "red" : log.status === "warning" ? "orange" : "green"}>
                        {log.status}
                      </Badge>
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
