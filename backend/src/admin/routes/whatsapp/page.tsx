import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ChatBubbleLeftRight } from "@medusajs/icons"
import {
  Button,
  Container,
  Heading,
  StatusBadge,
  Switch,
  Table,
  Text,
  Toaster,
  toast,
} from "@medusajs/ui"
import { useEffect, useState } from "react"

type TabType = "all" | "sent" | "otp" | "replies" | "errors"

const TAB_LABELS: { key: TabType; label: string }[] = [
  { key: "all", label: "All" },
  { key: "sent", label: "Sent" },
  { key: "otp", label: "OTP" },
  { key: "replies", label: "Replies" },
  { key: "errors", label: "Errors" },
]

const WhatsAppAdminPage = () => {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [flushing, setFlushing] = useState(false)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefs, setPrefs] = useState<Record<string, boolean>>({})
  const [tab, setTab] = useState<TabType>("all")

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await fetch("/admin/whatsapp", { credentials: "include" })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "Failed to load WhatsApp status")
      setData(json)
      if (json.notification_prefs) {
        setPrefs(json.notification_prefs)
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load WhatsApp status")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleFlushQueue = async () => {
    setFlushing(true)
    try {
      const res = await fetch("/admin/whatsapp", {
        method: "POST",
        credentials: "include",
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "Queue run failed")
      toast.success(`Processed ${json.processed || 0} due message(s)`)
      await loadData()
    } catch (err: any) {
      toast.error(err.message || "Could not process queue")
    } finally {
      setFlushing(false)
    }
  }

  const handleSavePrefs = async () => {
    setSavingPrefs(true)
    try {
      const res = await fetch("/admin/whatsapp", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsapp_notifications: prefs }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "Failed to save notification settings")
      if (json.notification_prefs) setPrefs(json.notification_prefs)
      toast.success("WhatsApp notification controls saved")
      await loadData()
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings")
    } finally {
      setSavingPrefs(false)
    }
  }

  const togglePref = (key: string, checked: boolean) => {
    setPrefs((prev) => ({ ...prev, [key]: checked }))
  }

  const logs: any[] = data?.logs || []
  const filteredLogs = logs.filter((l) => {
    const act = String(l.action || "").toLowerCase()
    if (tab === "sent") return act.includes("sent") || act.includes("queued")
    if (tab === "otp") return act.includes("otp")
    if (tab === "replies") return act.includes("inbound")
    if (tab === "errors") return l.status !== "success" || act.includes("failed") || act.includes("blocked")
    return true
  })

  return (
    <div className="space-y-6">
      <Toaster position="top-right" />

      {/* Overview & Connection */}
      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <Heading level="h1">WhatsApp</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Connection status, scheduled messages, COD OTPs, and customer replies.
            </Text>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="small" onClick={loadData} disabled={loading}>
              Refresh
            </Button>
            <Button variant="primary" size="small" onClick={handleFlushQueue} disabled={flushing}>
              {flushing ? "Sending..." : "Send Due Messages"}
            </Button>
          </div>
        </div>

        {data && (
          <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x">
            <div className="px-6 py-4 space-y-1.5">
              <Text size="xsmall" className="text-ui-fg-subtle">Instance</Text>
              <div className="flex items-center gap-2">
                <StatusBadge color={data.status.connected ? "green" : "red"}>
                  {data.status.connected ? "Connected" : "Disconnected"}
                </StatusBadge>
              </div>
              <Text size="xsmall" className="font-mono text-ui-fg-muted">
                {data.config.instance}
              </Text>
            </div>

            <div className="px-6 py-4 space-y-1.5">
              <Text size="xsmall" className="text-ui-fg-subtle">Order Updates</Text>
              <StatusBadge color={data.config.automation_enabled ? "green" : "grey"}>
                {data.config.automation_enabled ? "Active" : "Off"}
              </StatusBadge>
            </div>

            <div className="px-6 py-4 space-y-1.5">
              <Text size="xsmall" className="text-ui-fg-subtle">COD OTP Check</Text>
              <StatusBadge color={data.config.cod_otp_enabled ? "green" : "grey"}>
                {data.config.cod_otp_enabled ? "Active" : "Off"}
              </StatusBadge>
            </div>

            <div className="px-6 py-4 space-y-1.5">
              <Text size="xsmall" className="text-ui-fg-subtle">Sent Today</Text>
              <Text weight="plus" size="small" className="font-mono">
                {data.status.daily_sent} / {data.config.daily_limit}
              </Text>
            </div>

            <div className="px-6 py-4 space-y-1.5">
              <Text size="xsmall" className="text-ui-fg-subtle">Delivery Window</Text>
              <StatusBadge color={data.status.is_quiet_hours ? "orange" : "green"}>
                {data.status.is_quiet_hours ? "Quiet Hours" : "9 AM – 9 PM IST"}
              </StatusBadge>
            </div>
          </div>
        )}
      </Container>

      {/* WhatsApp Notification Controls */}
      <Container className="divide-y p-0">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Heading level="h2">WhatsApp Notification Controls</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Choose which automated WhatsApp updates are sent (COD OTP verification is always active).
            </Text>
          </div>
          <Button
            variant="primary"
            size="small"
            onClick={handleSavePrefs}
            isLoading={savingPrefs}
            disabled={loading}
          >
            Save Controls
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x">
          <div className="px-6 py-4 space-y-3">
            <Text weight="plus" size="small">Order Placed</Text>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Prepaid Orders</span>
              <Switch
                checked={Boolean(prefs.order_placed_prepaid)}
                onCheckedChange={(v) => togglePref("order_placed_prepaid", v)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>50% Advance + COD</span>
              <Switch
                checked={Boolean(prefs.order_placed_partial_50)}
                onCheckedChange={(v) => togglePref("order_placed_partial_50", v)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>100% Full COD</span>
              <Switch
                checked={Boolean(prefs.order_placed_full_cod)}
                onCheckedChange={(v) => togglePref("order_placed_full_cod", v)}
              />
            </label>
          </div>

          <div className="px-6 py-4 space-y-3">
            <Text weight="plus" size="small">Order Shipped</Text>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Prepaid Orders</span>
              <Switch
                checked={Boolean(prefs.dispatched_prepaid)}
                onCheckedChange={(v) => togglePref("dispatched_prepaid", v)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>COD / 50% Advance</span>
              <Switch
                checked={Boolean(prefs.dispatched_cod)}
                onCheckedChange={(v) => togglePref("dispatched_cod", v)}
              />
            </label>
          </div>

          <div className="px-6 py-4 space-y-3">
            <Text weight="plus" size="small">Out for Delivery</Text>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Prepaid Orders</span>
              <Switch
                checked={Boolean(prefs.out_for_delivery_prepaid)}
                onCheckedChange={(v) => togglePref("out_for_delivery_prepaid", v)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>COD / 50% Advance</span>
              <Switch
                checked={Boolean(prefs.out_for_delivery_cod)}
                onCheckedChange={(v) => togglePref("out_for_delivery_cod", v)}
              />
            </label>
          </div>

          <div className="px-6 py-4 space-y-3">
            <Text weight="plus" size="small">Order Delivered</Text>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Prepaid Orders</span>
              <Switch
                checked={Boolean(prefs.delivered_prepaid)}
                onCheckedChange={(v) => togglePref("delivered_prepaid", v)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>COD / 50% Advance</span>
              <Switch
                checked={Boolean(prefs.delivered_cod)}
                onCheckedChange={(v) => togglePref("delivered_cod", v)}
              />
            </label>
          </div>
        </div>
      </Container>

      {/* Scheduled Queue */}
      <Container className="divide-y p-0">
        <div className="px-6 py-4 flex items-center justify-between">
          <Heading level="h2">
            Scheduled Queue ({data?.queued?.length || 0})
          </Heading>
        </div>
        {!data?.queued?.length ? (
          <div className="px-6 py-6">
            <Text size="small" className="text-ui-fg-subtle">
              No messages scheduled in the queue.
            </Text>
          </div>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Type</Table.HeaderCell>
                <Table.HeaderCell>Recipient &amp; Order</Table.HeaderCell>
                <Table.HeaderCell>Scheduled (IST)</Table.HeaderCell>
                <Table.HeaderCell>Message</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {data.queued.map((job: any) => (
                <Table.Row key={job.id}>
                  <Table.Cell>
                    <StatusBadge color="blue">{job.type}</StatusBadge>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="text-xs">
                      <div className="font-mono font-semibold">+{job.waNumber}</div>
                      {job.display_id && (
                        <div className="text-ui-fg-subtle">
                          #{job.display_id} {job.customer_name ? `· ${job.customer_name}` : ""}
                        </div>
                      )}
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex items-center gap-2 text-xs">
                      <span>{new Date(job.deliverAfter).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                      {job.due_now && <StatusBadge color="orange">Due</StatusBadge>}
                    </div>
                  </Table.Cell>
                  <Table.Cell className="max-w-md">
                    <div className="text-xs whitespace-pre-wrap text-ui-fg-subtle">{job.text}</div>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Container>

      {/* Activity Log */}
      <Container className="divide-y p-0">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <Heading level="h2">Activity Log ({filteredLogs.length})</Heading>
          <div className="flex flex-wrap gap-1.5">
            {TAB_LABELS.map((t) => (
              <Button
                key={t.key}
                size="small"
                variant={tab === t.key ? "primary" : "secondary"}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="px-6 py-6">
            <Text size="small" className="text-ui-fg-subtle">
              No WhatsApp activity recorded yet.
            </Text>
          </div>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Time (IST)</Table.HeaderCell>
                <Table.HeaderCell>Event</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
                <Table.HeaderCell>Order / Cart</Table.HeaderCell>
                <Table.HeaderCell>Details</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {filteredLogs.map((log: any) => (
                <Table.Row key={log.id}>
                  <Table.Cell className="text-xs whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                  </Table.Cell>
                  <Table.Cell className="text-xs font-semibold">{log.action}</Table.Cell>
                  <Table.Cell>
                    <StatusBadge
                      color={
                        log.status === "success"
                          ? "green"
                          : log.status === "warning"
                          ? "orange"
                          : "red"
                      }
                    >
                      {log.status}
                    </StatusBadge>
                  </Table.Cell>
                  <Table.Cell className="text-xs font-mono">
                    {log.display_id ? `#${log.display_id}` : log.order_id || log.cart_id || "—"}
                    {log.phone ? ` · ${log.phone}` : ""}
                  </Table.Cell>
                  <Table.Cell className="max-w-md text-xs">
                    <div>{log.detail}</div>
                    {log.message && (
                      <div className="mt-1 text-ui-fg-subtle whitespace-pre-wrap border-l-2 pl-2">
                        {log.message}
                      </div>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "WhatsApp",
  icon: ChatBubbleLeftRight,
})

export default WhatsAppAdminPage
