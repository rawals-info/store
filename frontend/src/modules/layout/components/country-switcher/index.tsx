"use client"

import { useParams, usePathname } from "next/navigation"
import CountryFlagSelect from "@modules/common/components/country-flag-select"
import { updateRegion } from "@lib/data/cart"
import { FEATURED_STOREFRONT_CODES, getCountryDisplayName } from "@lib/constants/region-copy"

const REGION_OPTIONS = FEATURED_STOREFRONT_CODES.map((code) => {
  const isIn = code === "in"
  const name = getCountryDisplayName(code)
  return {
    value: code,
    code,
    label: isIn ? `${name} (INR ₹)` : `${name} (US$)`,
    shortLabel: isIn ? "IN · ₹" : `${code.toUpperCase()} · US$`,
  }
})

export default function CountrySwitcher({
  className = "",
  variant = "default",
  menuPlacement = "top",
}: {
  className?: string
  variant?: "default" | "compact"
  menuPlacement?: "top" | "bottom"
}) {
  const params = useParams()
  const pathname = usePathname()
  const currentCode = String(params?.countryCode || "in").toLowerCase()
  const activeValue = REGION_OPTIONS.some((o) => o.value === currentCode) ? currentCode : "us"

  const displayOptions = REGION_OPTIONS.map((o) => ({
    value: o.value,
    code: o.code,
    label: variant === "compact" ? o.shortLabel : o.label,
  }))

  const handleChange = async (nextCode: string) => {
    const clean = nextCode.toLowerCase()
    document.cookie = `taj_country=${clean}; path=/; max-age=31536000; SameSite=Lax`
    const rest = pathname?.replace(/^\/[a-zA-Z]{2}(?=\/|$)/, "") || ""
    try {
      await updateRegion(clean, rest || "/")
      window.dispatchEvent(new CustomEvent("cartUpdated"))
    } catch (err: any) {
      if (!String(err?.digest || "").startsWith("NEXT_REDIRECT")) {
        window.location.assign(`/${clean}${rest}`)
      } else {
        window.dispatchEvent(new CustomEvent("cartUpdated"))
      }
    }
  }

  return (
    <div className={`inline-flex items-center ${className}`}>
      <CountryFlagSelect
        ariaLabel="Select shipping country and currency"
        options={displayOptions}
        value={activeValue}
        onChange={handleChange}
        menuPlacement={menuPlacement}
        buttonClassName={
          variant === "compact"
            ? "text-[11px] font-bold text-slate-800 hover:text-amber-800 py-1 px-2 rounded-full bg-amber-50/90 border border-amber-200/80 whitespace-nowrap"
            : "text-xs font-semibold text-slate-700 hover:text-amber-800 py-0.5"
        }
      />
    </div>
  )
}
