"use client"

import { useEffect, useState } from "react"
import { useParams, usePathname } from "next/navigation"
import { X } from "lucide-react"
import { CountryFlag } from "@modules/common/components/country-flag-select"
import { updateRegion } from "@lib/data/cart"
import { resolveGeoStorefront } from "@lib/constants/region-copy"

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function detectVisitorCountry(): string | null {
  const geoCookie = getCookie("taj_geo")
  const resolvedFromCookie = resolveGeoStorefront(geoCookie)
  if (resolvedFromCookie) {
    return resolvedFromCookie
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""
    if (!tz) return null
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") return "in"
    if (
      tz.startsWith("America/Toronto") ||
      tz.startsWith("America/Vancouver") ||
      tz.startsWith("America/Edmonton") ||
      tz.startsWith("America/Winnipeg") ||
      tz.startsWith("America/Halifax")
    ) {
      return "ca"
    }
    if (tz === "Europe/London") return "gb"
    if (tz.startsWith("Australia/")) return "au"
    if (tz === "Asia/Singapore") return "sg"
    if (tz === "Asia/Dubai") return "ae"
    return "us"
  } catch {}
  return null
}

export default function RegionSuggestionToast() {
  const params = useParams()
  const pathname = usePathname() || ""
  const currentCode = String(params?.countryCode || "in").toLowerCase()
  const [suggestedCode, setSuggestedCode] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    setSwitching(false)
    if (pathname.includes("/checkout")) {
      setSuggestedCode(null)
      return
    }
    try {
      if (sessionStorage.getItem("taj_geo_dismissed") === "1") {
        setSuggestedCode(null)
        return
      }
    } catch {}

    const explicitPref = getCookie("taj_country")?.toLowerCase()
    if (explicitPref && explicitPref === currentCode) {
      setSuggestedCode(null)
      return
    }

    const detected = detectVisitorCountry()
    if (!detected) return

    const currentlyIntl = currentCode !== "in"
    const detectedIntl = detected !== "in"

    if (detected === "in" && currentlyIntl) {
      setSuggestedCode("in")
    } else if (detectedIntl && !currentlyIntl) {
      setSuggestedCode(detected)
    } else {
      setSuggestedCode(null)
    }
  }, [currentCode, pathname])

  if (!suggestedCode || pathname.includes("/checkout")) {
    return null
  }

  const switchToSuggested = async () => {
    setSwitching(true)
    const target = suggestedCode.toLowerCase()
    document.cookie = `taj_country=${target}; path=/; max-age=31536000; SameSite=Lax`
    try {
      sessionStorage.setItem("taj_geo_dismissed", "1")
    } catch {}
    const rest = pathname.replace(/^\/[a-zA-Z]{2}(?=\/|$)/, "") || "/"
    try {
      await updateRegion(target, rest)
      window.dispatchEvent(new CustomEvent("cartUpdated"))
    } catch (err: any) {
      if (!String(err?.digest || "").startsWith("NEXT_REDIRECT")) {
        window.location.assign(`/${target}${rest === "/" ? "" : rest}`)
      } else {
        window.dispatchEvent(new CustomEvent("cartUpdated"))
      }
    } finally {
      setSwitching(false)
      setSuggestedCode(null)
    }
  }

  const dismissAndStay = () => {
    document.cookie = `taj_country=${currentCode}; path=/; max-age=31536000; SameSite=Lax`
    try {
      sessionStorage.setItem("taj_geo_dismissed", "1")
    } catch {}
    setSuggestedCode(null)
  }

  const isSuggestingIndia = suggestedCode === "in"

  return (
    <div
      role="dialog"
      aria-label="Region suggestion"
      className="fixed bottom-4 right-4 z-[60] max-w-xs w-[calc(100vw-2rem)] rounded-2xl bg-white/95 backdrop-blur-md border border-amber-200/90 shadow-2xl p-4 font-jakarta text-slate-800"
    >
      <button
        type="button"
        onClick={dismissAndStay}
        aria-label="Close region suggestion"
        className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="flex items-start gap-2.5 pr-5">
        <div className="mt-0.5">
          <CountryFlag code={suggestedCode} className="w-6 h-4 rounded-[3px] object-cover shadow-2xs" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-900 leading-snug">
            {isSuggestingIndia ? "Looks like you're in India" : "Shipping outside India?"}
          </p>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            {isSuggestingIndia
              ? "Switch to our India store for ₹ INR prices, 24–48h Express Delivery & COD."
              : "Switch to our Global store for USD ($) prices & 5–8 day Worldwide Air Express."}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-3">
        <button
          type="button"
          disabled={switching}
          onClick={switchToSuggested}
          className="flex-1 py-2 px-3 rounded-xl bg-petha-amber hover:bg-petha-saffron text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
        >
          {switching
            ? "Switching..."
            : isSuggestingIndia
            ? "Go to India (₹ INR)"
            : "Go to Global ($ USD)"}
        </button>
        <button
          type="button"
          onClick={dismissAndStay}
          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
        >
          {isSuggestingIndia ? "Stay ($)" : "Stay (₹)"}
        </button>
      </div>
    </div>
  )
}
