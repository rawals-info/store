"use client"

import { useEffect, useState } from "react"
import { useParams, usePathname } from "next/navigation"
import { X } from "lucide-react"
import { CountryFlag } from "@modules/common/components/country-flag-select"
import { updateRegion } from "@lib/data/cart"
import { getRegionGuidance, type RegionGuidance } from "@lib/constants/region-copy"
import { usePromotion } from "@lib/context/promotion-context"

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function detectRawVisitorCountry(): string | null {
  const geoCookie = getCookie("taj_geo")
  if (geoCookie && /^[a-z]{2}$/i.test(geoCookie)) {
    return geoCookie.toLowerCase()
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
    if (tz === "Asia/Tokyo") return "jp"
    if (tz === "Asia/Ho_Chi_Minh" || tz === "Asia/Saigon") return "vn"
    if (tz.startsWith("Europe/Moscow")) return "ru"
    if (tz === "Asia/Tehran") return "ir"
    return "us"
  } catch {}
  return null
}

export default function RegionSuggestionToast() {
  const params = useParams()
  const pathname = usePathname() || ""
  const currentCode = String(params?.countryCode || "in").toLowerCase()
  const { threshold } = usePromotion()
  const [guidance, setGuidance] = useState<RegionGuidance | null>(null)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    setSwitching(false)
    if (pathname.includes("/checkout")) {
      setGuidance(null)
      return
    }
    try {
      if (sessionStorage.getItem(`taj_geo_dismissed_${currentCode}`) === "1") {
        setGuidance(null)
        return
      }
    } catch {}

    const detectedGeo = detectRawVisitorCountry()
    setGuidance(getRegionGuidance({ detectedGeo, currentCode, indiaFreeThreshold: threshold }))
  }, [currentCode, pathname, threshold])

  if (!guidance || pathname.includes("/checkout")) {
    return null
  }

  const switchToTarget = async () => {
    setSwitching(true)
    const target = guidance.targetCode.toLowerCase()
    document.cookie = `taj_country=${target}; path=/; max-age=31536000; SameSite=Lax`
    try {
      sessionStorage.setItem(`taj_geo_dismissed_${target}`, "1")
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
      setGuidance(null)
    }
  }

  const dismissAndStay = () => {
    document.cookie = `taj_country=${currentCode}; path=/; max-age=31536000; SameSite=Lax`
    try {
      sessionStorage.setItem(`taj_geo_dismissed_${currentCode}`, "1")
    } catch {}
    setGuidance(null)
  }

  const switchBtn = (
    <button
      key="switch"
      type="button"
      onClick={switchToTarget}
      disabled={switching}
      className={
        guidance.primaryFirst
          ? "flex-1 px-3 py-2 rounded-xl bg-petha-amber hover:bg-petha-saffron text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
          : "px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
      }
    >
      {switching ? "Switching..." : guidance.primaryLabel}
    </button>
  )

  const stayBtn = (
    <button
      key="stay"
      type="button"
      onClick={dismissAndStay}
      className={
        guidance.primaryFirst
          ? "px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold transition-colors cursor-pointer"
          : "flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
      }
    >
      {guidance.secondaryLabel}
    </button>
  )

  return (
    <div
      role="dialog"
      aria-label="Region suggestion"
      className={`fixed bottom-4 right-4 z-[60] max-w-sm w-[calc(100vw-2rem)] rounded-2xl bg-white/95 backdrop-blur-md shadow-2xl p-4 font-jakarta text-slate-800 border ${
        guidance.tone === "warning" ? "border-amber-300" : "border-slate-200"
      }`}
    >
      <button
        type="button"
        onClick={dismissAndStay}
        aria-label="Close region suggestion"
        className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="flex items-start gap-3 pr-5">
        <div className="mt-0.5 p-1.5 rounded-lg bg-amber-50 border border-amber-200/70 shrink-0">
          <CountryFlag code={guidance.flagCode} className="w-5 h-3.5 rounded-[2px] object-cover" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-900">{guidance.title}</p>
          <p className="text-[11px] text-slate-600 leading-relaxed">{guidance.body}</p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {guidance.primaryFirst ? [switchBtn, stayBtn] : [stayBtn, switchBtn]}
      </div>
    </div>
  )
}
