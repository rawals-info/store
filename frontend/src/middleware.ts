import { NextRequest, NextResponse } from "next/server"
import { getDefaultCountry } from "./lib/util/get-default-country"
import { getValidCountries } from "./lib/util/get-valid-countries"
import { resolveGeoStorefront } from "./lib/constants/region-copy"

// Cache for valid countries and default country
let cachedValidCountries: string[] | null = null
let cachedDefaultCountry: string | null = null
let cacheTimestamp = 0
const CACHE_TTL = 24 * 60 * 60 * 1000 // 24 hours (resets on frontend rebuild/deploy)

// Paths that should have longer cache times (static content)
const STATIC_PATHS = [
  '/api/static',
  '/_next/static',
  '/images',
  '/fonts',
  '/icons',
  '/favicon.ico',
]

// Paths that should never be cached
const DYNAMIC_PATHS = [
  '/api/auth',
  '/api/checkout',
  '/api/cart',
]

/**
 * Get the default country and valid countries with caching
 */
async function getCountryData() {
  const now = Date.now()
  
  // Use cached data if available and not expired
  if (cachedValidCountries && cachedDefaultCountry && (now - cacheTimestamp < CACHE_TTL)) {
    return {
      validCountries: cachedValidCountries,
      defaultCountry: cachedDefaultCountry
    }
  }
  
  // Otherwise fetch fresh data
  try {
    const [validCountries, defaultCountry] = await Promise.all([
      getValidCountries(),
      getDefaultCountry()
    ])
    
    // Update cache
    cachedValidCountries = validCountries
    cachedDefaultCountry = defaultCountry
    cacheTimestamp = now
    
    return {
      validCountries,
      defaultCountry
    }
  } catch (error) {
    console.error("Error fetching country data:", error)
    
    // Fallback to whatever we have in cache, or empty arrays if nothing
    return {
      validCountries: cachedValidCountries || [],
      defaultCountry: cachedDefaultCountry || "in"
    }
  }
}

const ipGeoCache = new Map<string, { country: string; expires: number }>()
const IP_GEO_TTL_MS = 24 * 60 * 60 * 1000
const IP_GEO_MAX_ENTRIES = 5000

const BOT_UA_RE =
  /bot|crawl|spider|slurp|mediapartners|facebookexternalhit|whatsapp|lighthouse|headless|bytespider|petalbot|applebot|gptbot|oai-searchbot|claudebot|perplexitybot/i

function isBotRequest(req: NextRequest): boolean {
  const ua = req.headers.get("user-agent") || ""
  return BOT_UA_RE.test(ua)
}

function isPrivateIp(ip: string): boolean {
  return (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd")
  )
}

function extractClientIp(req: NextRequest): string | null {
  const forwarded = req.headers.get("x-forwarded-for")
  if (forwarded) {
    for (const part of forwarded.split(",")) {
      const candidate = part.trim().replace(/^::ffff:/i, "")
      if (candidate && !isPrivateIp(candidate)) return candidate
    }
  }
  const realIp = req.headers.get("x-real-ip")?.trim().replace(/^::ffff:/i, "")
  if (realIp && !isPrivateIp(realIp)) return realIp
  return null
}

function extractAcceptLanguageCountry(req: NextRequest): string | null {
  const al = req.headers.get("accept-language") || ""
  const regionMatch = al.match(/\b[a-z]{2}-([a-z]{2})\b/i)
  if (regionMatch?.[1]) return regionMatch[1].toLowerCase()
  const primary = al.split(",")[0]?.trim().toLowerCase() || ""
  if (primary.startsWith("ja")) return "jp"
  if (primary.startsWith("vi")) return "vn"
  if (primary.startsWith("hi")) return "in"
  return null
}

/**
 * Utility: best-effort extraction of the visitor's ISO-2 country code.
 * 1. Prefer Next.js Edge `request.geo` / CDN headers.
 * 2. Fallback to `taj_geo` cookie.
 * 3. Fallback to cached IP lookup (for CapRover nginx without Cloudflare geo headers) and Accept-Language.
 */
function getGeoIpCountry(req: NextRequest): string | null {
  const geoCountry =
    (req as any).geo?.country ||
    req.headers.get("cloudfront-viewer-country") ||
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("x-country-code") ||
    req.headers.get("cf-ipcountry")

  if (geoCountry && /^[a-zA-Z]{2}$/.test(geoCountry.trim())) {
    return geoCountry.trim().toLowerCase()
  }
  return null
}

async function lookupGeoIpCountry(req: NextRequest): Promise<string | null> {
  const headerGeo = getGeoIpCountry(req)
  if (headerGeo) return headerGeo

  const geoCookie = req.cookies.get("taj_geo")?.value?.trim().toLowerCase()
  if (geoCookie && /^[a-z]{2}$/.test(geoCookie)) {
    return geoCookie
  }

  const ip = extractClientIp(req)
  if (ip) {
    const cached = ipGeoCache.get(ip)
    if (cached && cached.expires > Date.now()) {
      return cached.country
    }
    try {
      const res = await fetch(`https://api.country.is/${encodeURIComponent(ip)}`, {
        signal: AbortSignal.timeout(900),
      })
      if (res.ok) {
        const data = (await res.json()) as { country?: string }
        const iso = String(data?.country || "").trim().toLowerCase()
        if (/^[a-z]{2}$/.test(iso)) {
          if (ipGeoCache.size >= IP_GEO_MAX_ENTRIES) {
            const firstKey = ipGeoCache.keys().next().value
            if (firstKey) ipGeoCache.delete(firstKey)
          }
          ipGeoCache.set(ip, { country: iso, expires: Date.now() + IP_GEO_TTL_MS })
          return iso
        }
      }
    } catch {
      // Ignore network/timeout errors and fall back to Accept-Language
    }
  }

  return extractAcceptLanguageCountry(req)
}

/**
 * Middleware to handle region selection, caching, and performance optimization.
 */
export async function middleware(request: NextRequest) {
  try {
    const { pathname } = request.nextUrl

    // Skip middleware for paths that should be handled by next.config.js redirects
    // Let next.config.js redirects handle non-country paths like /about → /in/about
    const skipPaths = [
      /^\/api\//,
      /^\/\_next\//,
      /^\/favicon\.ico$/,
      /^\/sitemap\.xml$/,
      /^\/robots\.txt$/,
      /^\/server-sitemap\.xml$/,
      /^\/blog-sitemap\.xml$/,
    ]
    if (skipPaths.some((re) => re.test(pathname))) {
      return NextResponse.next()
    }

    // 1) Host normalization: force apex domain (no www)
    const currentHost = request.nextUrl.hostname
    if (currentHost && currentHost.toLowerCase().startsWith('www.')) {
      const apexHost = currentHost.replace(/^www\./i, '')
      const url = new URL(request.url)
      url.hostname = apexHost
      return NextResponse.redirect(url, 308)
    }

    // Check if the URL has Builder.io preview parameters
    const isPreviewing =
      request.nextUrl.searchParams.has("builder.preview") ||
      request.nextUrl.searchParams.has("__builder_editing__");

    // If the page is in Builder.io preview mode, skip redirect logic
    if (isPreviewing) {
      return NextResponse.next();
    }

    // Strip empty ?q parameters to avoid duplicate-URL crawl noise
    if (request.nextUrl.searchParams.has("q") && (request.nextUrl.searchParams.get("q") ?? "") === "") {
      const cleanUrl = new URL(request.url)
      cleanUrl.searchParams.delete("q")
      return NextResponse.redirect(cleanUrl, 308)
    }
    
    // Get country data from backend (cached)
    const { validCountries, defaultCountry } = await getCountryData()
    const isGetOrHead = request.method === "GET" || request.method === "HEAD"
    const isBot = isBotRequest(request)
    const rawCookieCountry = request.cookies.get("taj_country")?.value?.trim().toLowerCase() || ""
    const explicitCountryCookie = /^[a-z]{2}$/.test(rawCookieCountry) ? rawCookieCountry : null
    
    // First, check for nested country codes like /us/in or /us/ae
    const nestedCountryMatch = pathname.match(/^\/([a-z]{2})\/([a-z]{2})($|\/)/)
    
    if (nestedCountryMatch) {
      // Get the second country code
      const secondCountryCode = nestedCountryMatch[2]
      
      // Only redirect if the second code is a valid country code
      if (validCountries.includes(secondCountryCode)) {
        // Get the rest of the path after the second country code
        const restOfPath = pathname.substring(pathname.indexOf(secondCountryCode) + 2)
        
        // Create a new URL with just the second country code
        const newUrl = new URL(`/${secondCountryCode}${restOfPath}`, request.url)
        
        // Redirect to the normalized URL
        return NextResponse.redirect(newUrl)
      }
    }
    
    // Get country code from URL
    const urlCountryCode = pathname.split("/")[1]?.toLowerCase()
    
    // Create a response object we can modify
    let response = NextResponse.next()
    
    // Add cache headers based on path
    if (process.env.NODE_ENV === 'production') {
      // Check if the path is for static assets
      if (STATIC_PATHS.some(path => pathname.startsWith(path))) {
        // Static assets can be cached longer
        response.headers.set(
          'Cache-Control',
          'public, max-age=31536000, immutable'
        )
      } 
      // Never cache dynamic endpoints
      else if (DYNAMIC_PATHS.some(path => pathname.startsWith(path))) {
        response.headers.set(
          'Cache-Control',
          'no-store, no-cache, must-revalidate, proxy-revalidate'
        )
        response.headers.set('Pragma', 'no-cache')
        response.headers.set('Expires', '0')
      } 
      // For regular pages, use a balanced approach
      else {
        response.headers.set(
          'Cache-Control',
          'public, max-age=10, s-maxage=30, stale-while-revalidate=59'
        )
      }
    }

    // If URL has a cart_id parameter (from abandoned cart recovery email/link), set the cookie
    const recoveryCartId = request.nextUrl.searchParams.get("cart_id")
    if (recoveryCartId) {
      response.cookies.set("_medusa_cart_id", recoveryCartId, {
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      })
    }

    // If URL already has a valid country code:
    // - On first visit (no taj_country cookie, non-bot GET/HEAD, not on /checkout), auto-redirect
    //   international visitors away from /in (and listed-country visitors like /ca to /ca).
    if (validCountries.includes(urlCountryCode)) {
      if (isGetOrHead && !isBot && !explicitCountryCookie && !pathname.includes("/checkout")) {
        const detectedGeo = await lookupGeoIpCountry(request)
        const targetStorefront = resolveGeoStorefront(detectedGeo)
        if (
          targetStorefront &&
          validCountries.includes(targetStorefront) &&
          targetStorefront !== urlCountryCode
        ) {
          const restPath = pathname.replace(/^\/[a-z]{2}(?=\/|$)/i, "")
          const normalizedRest = restPath === "/" ? "" : restPath
          const queryString = request.nextUrl.search || ""
          const redir = NextResponse.redirect(
            `${request.nextUrl.origin}/${targetStorefront}${normalizedRest}${queryString}`,
            307
          )
          redir.cookies.set("taj_country", targetStorefront, {
            path: "/",
            maxAge: 60 * 60 * 24 * 365,
            sameSite: "lax",
          })
          if (detectedGeo) {
            redir.cookies.set("taj_geo", detectedGeo, {
              path: "/",
              maxAge: 60 * 60 * 24,
              sameSite: "lax",
            })
          }
          if (!request.cookies.get("_medusa_cache_id")) {
            redir.cookies.set("_medusa_cache_id", crypto.randomUUID(), {
              maxAge: 60 * 60 * 24,
            })
          }
          return redir
        }
        if (detectedGeo) {
          response.cookies.set("taj_geo", detectedGeo, {
            path: "/",
            maxAge: 60 * 60 * 24,
            sameSite: "lax",
          })
        }
      } else if (isGetOrHead && !isBot && !request.cookies.get("taj_geo")?.value) {
        const detectedGeo = await lookupGeoIpCountry(request)
        if (detectedGeo) {
          response.cookies.set("taj_geo", detectedGeo, {
            path: "/",
            maxAge: 60 * 60 * 24,
            sameSite: "lax",
          })
        }
      }

      // Set cache ID cookie if not already set
      let cacheIdCookie = request.cookies.get("_medusa_cache_id")
      if (!cacheIdCookie) {
        response.cookies.set("_medusa_cache_id", crypto.randomUUID(), {
          maxAge: 60 * 60 * 24,
        })
      }
      return response
    }

    // Check if the URL is a static asset
    if (pathname.includes(".")) {
      return response
    }

    // Decide where to send the visitor on root `/` or unsupported prefix (e.g. `/ru`, `/jp`)
    const detectedGeo = !explicitCountryCookie && isGetOrHead && !isBot
      ? await lookupGeoIpCountry(request)
      : null
    const resolvedFromGeo = resolveGeoStorefront(explicitCountryCookie || detectedGeo)
    const preferredCountry =
      resolvedFromGeo && validCountries.includes(resolvedFromGeo)
        ? resolvedFromGeo
        : defaultCountry

    const isUnsupportedVisitor =
      !resolvedFromGeo || !validCountries.includes(resolvedFromGeo)

    // Strip unsupported 2-letter country prefix (e.g. /ru or /ru/products -> /us or /in)
    // so visiting an unsupported region never redirects to /in/ru (404).
    const strippedUnsupported = /^[a-z]{2}$/i.test(urlCountryCode || "")
      ? pathname.replace(/^\/[a-z]{2}(?=\/|$)/i, "")
      : pathname
    const redirectPath = strippedUnsupported === "/" ? "" : strippedUnsupported
    const queryString = request.nextUrl.search ? request.nextUrl.search : ""
    const redirectUrl = `${request.nextUrl.origin}/${preferredCountry}${redirectPath}${queryString}`

    // Use 307 temporary redirect so geo/cookie country preferences are never permanently cached by browsers
    response = NextResponse.redirect(redirectUrl, 307)

    if (recoveryCartId) {
      response.cookies.set("_medusa_cart_id", recoveryCartId, {
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      })
    }

    // Set cache ID cookie
    response.cookies.set("_medusa_cache_id", crypto.randomUUID(), {
      maxAge: 60 * 60 * 24,
    })

    if (detectedGeo) {
      response.cookies.set("taj_geo", detectedGeo, {
        path: "/",
        maxAge: 60 * 60 * 24,
        sameSite: "lax",
      })
    }
    if (!isBot && !explicitCountryCookie && resolvedFromGeo) {
      response.cookies.set("taj_country", preferredCountry, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      })
    }

    // Flag unsupported visitors so the client can show a notice once
    if (isUnsupportedVisitor) {
      response.cookies.set("unsupported_country", "1", {
        path: "/",
        maxAge: 60 * 5, // 5 minutes is enough for first page-load
      })
    }

    return response
  } catch (error) {
    console.error("Middleware error:", error)
    // In case of any error, just proceed with the request
    return NextResponse.next()
  }
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|images|assets|png|svg|jpg|jpeg|gif|webp).*)",
  ],
}
