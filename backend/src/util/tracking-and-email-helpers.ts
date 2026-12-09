export interface TrackingInfo {
  courierName: string
  trackingNumber: string
  trackingUrl: string
  hasTracking: boolean
}

export const COURIER_MAP: Record<string, string> = {
  dtdc: "DTDC Express Air",
  delhivery: "Delhivery Air",
  bluedart: "BlueDart Express",
  shiprocket: "Shiprocket Express",
  xpressbees: "Xpressbees",
  ecom: "Ecom Express",
  indiapost: "India Post Speed Post",
  shadowfax: "Shadowfax",
}

export function formatCourierName(courierCode?: string | null): string {
  const code = String(courierCode || "").trim().toLowerCase()
  if (!code || code === "other" || code === "manual") return "Express Air Courier"
  return COURIER_MAP[code] || `${code.toUpperCase()} Express`
}

export function sanitizeTrackingCandidate(val: unknown): string {
  if (val == null) return ""
  const s = String(val).trim()
  if (!s || s === "#" || s === "-" || s.toLowerCase() === "null" || s.toLowerCase() === "undefined") {
    return ""
  }
  return s
}

function isUsableUrl(val: string): boolean {
  const s = sanitizeTrackingCandidate(val)
  if (!s) return false
  return s.startsWith("http://") || s.startsWith("https://") || s.includes("aftership.com/")
}

export function extractTrackingFromLabels(
  labels: Array<{ tracking_url?: string | null; tracking_number?: string | null }> | undefined | null
): string {
  if (!Array.isArray(labels) || labels.length === 0) return ""
  for (const label of labels) {
    const url = sanitizeTrackingCandidate(label?.tracking_url)
    const num = sanitizeTrackingCandidate(label?.tracking_number)
    if (isUsableUrl(url)) return url
    if (num) return num
  }
  return ""
}

export function buildManualTrackingUrl(
  courierCode: string | undefined,
  trackingNumber: string,
  customUrl?: string
): string {
  const cleanCustom = sanitizeTrackingCandidate(customUrl)
  if (cleanCustom && (cleanCustom.startsWith("http://") || cleanCustom.startsWith("https://"))) {
    return cleanCustom
  }
  const cleanNum = sanitizeTrackingCandidate(trackingNumber)
  if (!cleanNum) return ""
  const code = String(courierCode || "").trim().toLowerCase()
  if (code && code !== "other" && code !== "manual") {
    return `https://www.aftership.com/track/${encodeURIComponent(code)}/${encodeURIComponent(cleanNum)}`
  }
  return `https://www.aftership.com/track?t=${encodeURIComponent(cleanNum)}`
}

export function parseTracking(
  rawTracking: string | undefined,
  explicitCourier?: string | null
): TrackingInfo {
  const trimmed = sanitizeTrackingCandidate(rawTracking)
  const fallbackCourier = explicitCourier ? formatCourierName(explicitCourier) : "Express Air Cargo"

  if (!trimmed) {
    return {
      courierName: fallbackCourier,
      trackingNumber: "Dispatched & Handed Over",
      trackingUrl: "",
      hasTracking: false,
    }
  }

  // 1. AfterShip URL: /track/:courier/:awb or ?c=...&t=...
  if (trimmed.includes("aftership.com/track")) {
    try {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`)
      let courierCode = url.searchParams.get("c") || ""
      let trackingNum = url.searchParams.get("t") || ""

      if (!trackingNum) {
        const segments = url.pathname.split("/").filter(Boolean)
        const trackIdx = segments.indexOf("track")
        if (trackIdx !== -1 && segments.length > trackIdx + 2) {
          courierCode = segments[trackIdx + 1]
          trackingNum = segments[trackIdx + 2]
        } else if (trackIdx !== -1 && segments.length > trackIdx + 1) {
          trackingNum = segments[trackIdx + 1]
        }
      }

      const cleanTrackingNum = sanitizeTrackingCandidate(
        trackingNum ? trackingNum.replace(/[?&#/].*$/, "") : ""
      )
      if (cleanTrackingNum) {
        const resolvedCode = courierCode || String(explicitCourier || "").trim()
        const formattedCourier = resolvedCode ? formatCourierName(resolvedCode) : "Express Air Courier"
        const cleanUrl = resolvedCode
          ? `https://www.aftership.com/track/${resolvedCode.toLowerCase()}/${cleanTrackingNum}`
          : (trimmed.startsWith("http") ? trimmed : `https://${trimmed}`).replace(/\?+$/, "")

        return {
          courierName: formattedCourier,
          trackingNumber: cleanTrackingNum,
          trackingUrl: cleanUrl,
          hasTracking: true,
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Direct courier tracking URL (Delhivery, BlueDart, DTDC, Shiprocket, India Post)
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const url = new URL(trimmed)
      let courier = explicitCourier ? formatCourierName(explicitCourier) : "Express Air Courier"
      if (url.hostname.includes("delhivery")) courier = "Delhivery Air"
      else if (url.hostname.includes("bluedart")) courier = "BlueDart Express"
      else if (url.hostname.includes("dtdc")) courier = "DTDC Express Air"
      else if (url.hostname.includes("shiprocket")) courier = "Shiprocket Express"
      else if (url.hostname.includes("indiapost")) courier = "India Post Speed Post"

      const lastSegment = url.pathname.split("/").filter(Boolean).pop() || url.searchParams.get("t") || "Live Tracking"
      return {
        courierName: courier,
        trackingNumber: sanitizeTrackingCandidate(lastSegment.replace(/[?&#/].*$/, "")) || "Live Tracking",
        trackingUrl: trimmed.replace(/\?+$/, ""),
        hasTracking: true,
      }
    } catch {
      // fall through
    }
  }

  // 3. Prefix format in core Medusa modal: e.g. "DTDC:7D146342958" or "DTDC 7D146342958"
  const prefixMatch = trimmed.match(/^([a-zA-Z]+)\s*[:\-]\s*([A-Za-z0-9_-]{4,})$/)
  if (prefixMatch) {
    const code = prefixMatch[1].toLowerCase()
    const awb = prefixMatch[2]
    if (COURIER_MAP[code]) {
      return {
        courierName: COURIER_MAP[code],
        trackingNumber: awb,
        trackingUrl: buildManualTrackingUrl(code, awb),
        hasTracking: true,
      }
    }
  }

  // 4. Raw AWB / Tracking code (with optional explicit courier from metadata)
  const resolvedCode = String(explicitCourier || "").trim().toLowerCase()
  return {
    courierName: resolvedCode ? formatCourierName(resolvedCode) : "Express Air Courier",
    trackingNumber: trimmed,
    trackingUrl: buildManualTrackingUrl(resolvedCode || undefined, trimmed),
    hasTracking: true,
  }
}

export function toEmailSafeThumbnail(
  rawUrl: string | undefined | null,
  storefrontUrl = process.env.STOREFRONT_URL || "https://tajpetha.in"
): string {
  const s = sanitizeTrackingCandidate(rawUrl)
  if (!s) return ""

  let url = s
  if (url.startsWith("/")) {
    const base = storefrontUrl.replace(/\/$/, "")
    url = `${base}${url}`
  }

  // Email clients (Zoho, Outlook) often fail on .webp; request JPEG from Cloudinary
  if (url.includes("res.cloudinary.com") && url.includes("/image/upload/")) {
    const marker = "/image/upload/"
    const idx = url.indexOf(marker)
    const after = url.slice(idx + marker.length)
    if (!after.startsWith("f_jpg") && !after.startsWith("f_png")) {
      url = `${url.slice(0, idx + marker.length)}f_jpg,w_120,q_auto/${after}`
    }
  }

  if (url.startsWith("http://") && !url.includes("localhost") && !url.includes("127.0.0.1")) {
    url = `https://${url.slice("http://".length)}`
  }

  return url
}

export interface ShipmentLabelInput {
  tracking_number?: string | null
  tracking_url?: string | null
  label_url?: string | null
}

export function normalizeShipmentLabels(
  labels: ShipmentLabelInput[] | undefined | null
): {
  labels: Array<{ tracking_number: string; tracking_url: string; label_url: string }>
  detectedCourierCode: string | null
} {
  if (!Array.isArray(labels) || labels.length === 0) {
    return { labels: [], detectedCourierCode: null }
  }

  let detectedCourierCode: string | null = null
  const normalized = labels
    .map((lbl) => {
      const raw = extractTrackingFromLabels([lbl])
      if (!raw) return null
      const parsed = parseTracking(raw)
      if (!parsed.hasTracking) return null

      // Detect courier code from prefix or URL so metadata stays in sync
      const prefix = raw.match(/^([a-zA-Z]+)\s*[:\-]\s*[A-Za-z0-9_-]{4,}$/)
      if (prefix && COURIER_MAP[prefix[1].toLowerCase()]) {
        detectedCourierCode = prefix[1].toLowerCase()
      } else {
        for (const code of Object.keys(COURIER_MAP)) {
          if (parsed.trackingUrl.toLowerCase().includes(`/${code}/`) || parsed.trackingUrl.toLowerCase().includes(`${code}.`)) {
            detectedCourierCode = code
            break
          }
        }
      }

      const finalUrl = parsed.trackingUrl || sanitizeTrackingCandidate(lbl?.tracking_url)
      return {
        tracking_number: parsed.trackingNumber,
        tracking_url: finalUrl,
        label_url: sanitizeTrackingCandidate(lbl?.label_url) || finalUrl,
      }
    })
    .filter((x): x is { tracking_number: string; tracking_url: string; label_url: string } => x !== null)

  return { labels: normalized, detectedCourierCode }
}
