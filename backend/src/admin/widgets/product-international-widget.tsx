import { useState, useEffect } from "react"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Container, Heading, Text, Button, Input, Switch, StatusBadge, toast, Toaster } from "@medusajs/ui"

const ProductInternationalWidget = ({ data: product }: { data: any }) => {
  const meta = (product?.metadata || {}) as Record<string, any>
  const parseEligible = (m: Record<string, any>) =>
    m?.international_eligible === true || String(m?.international_eligible).toLowerCase() === "true"

  const [eligible, setEligible] = useState<boolean>(parseEligible(meta))
  const [weightGrams, setWeightGrams] = useState<string>(String(meta.weight_grams || "500"))
  const [hsnCode, setHsnCode] = useState<string>(String(meta.hsn_code || "17049090"))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const m = (product?.metadata || {}) as Record<string, any>
    setEligible(parseEligible(m))
    if (m.weight_grams !== undefined) setWeightGrams(String(m.weight_grams))
    if (m.hsn_code !== undefined) setHsnCode(String(m.hsn_code))
  }, [product?.id, product?.metadata])

  const persistMetadata = async (nextEligible: boolean) => {
    setSaving(true)
    try {
      const resp = await fetch(`/admin/products/${product.id}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metadata: {
            ...meta,
            international_eligible: nextEligible,
            weight_grams: Math.max(50, Number(weightGrams) || 500),
            hsn_code: hsnCode.trim() || "17049090",
          },
        }),
      })
      if (!resp.ok) {
        const j = await resp.json().catch(() => ({}))
        throw new Error(j.message || "Failed to update international settings")
      }
      toast.success(
        nextEligible
          ? "Product marked Eligible for International Shipping"
          : "Product restricted to India Delivery Only"
      )
    } catch (err: any) {
      setEligible(!nextEligible)
      toast.error(err.message || "Could not save product eligibility")
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = (nextVal: boolean) => {
    setEligible(nextVal)
    void persistMetadata(nextVal)
  }

  const handleSave = () => persistMetadata(eligible)

  return (
    <Container className="divide-y p-0">
      <Toaster position="top-right" />
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <div>
          <Heading level="h2">International Shipping &amp; Export Settings</Heading>
          <Text size="xsmall" className="text-ui-fg-subtle">
            Control whether this product can be shipped outside India (block perishables like Paan Petha)
          </Text>
        </div>
        <StatusBadge color={eligible ? "green" : "orange"}>
          {eligible ? "Ships Worldwide" : "India Only"}
        </StatusBadge>
      </div>

      <div className="px-6 py-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <Text weight="plus" size="small">Eligible for International Air Express</Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              When OFF, international customers cannot add this item to cart or check out
            </Text>
          </div>
          <Switch checked={eligible} disabled={saving} onCheckedChange={handleToggle} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Text size="xsmall" className="mb-1">Default Net Weight (grams)</Text>
            <Input
              type="number"
              min="50"
              value={weightGrams}
              onChange={(e) => setWeightGrams(e.target.value)}
            />
          </div>
          <div>
            <Text size="xsmall" className="mb-1">Customs HSN Code</Text>
            <Input
              value={hsnCode}
              onChange={(e) => setHsnCode(e.target.value)}
              placeholder="17049090"
            />
          </div>
        </div>

        <Button variant="primary" size="small" onClick={handleSave} isLoading={saving}>
          Save Export Settings
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "product.details.after",
})

export default ProductInternationalWidget
