"use client"

import Script from 'next/script'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useRef, Suspense } from 'react'

// Configuration & IDs
const GA_TRACKING_ID = process.env.NEXT_PUBLIC_GA_ID || 'G-XXXXXXXXXX'
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID || ''
const FB_PIXEL_ID = process.env.NEXT_PUBLIC_FB_PIXEL_ID || ''

export function resolveTrackingCurrency(currency?: string, pathnameOverride?: string): string {
  const clean = String(currency || '').trim().toUpperCase()
  if (clean) return clean
  const path =
    pathnameOverride ??
    (typeof window !== 'undefined' ? window.location.pathname : '/in')
  const seg = path.split('/')[1]?.toLowerCase()
  return seg && seg !== 'in' && /^[a-z]{2}$/.test(seg) ? 'USD' : 'INR'
}

export function getGaClientId(): string | undefined {
  if (typeof document === 'undefined') return undefined
  const m = document.cookie.match(/(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)/)
  return m?.[1] || undefined
}

declare global {
  interface Window {
    gtag?: (...args: any[]) => void
    dataLayer?: any[]
    fbq?: (...args: any[]) => void
    clarity?: (...args: any[]) => void
  }
}

/**
 * Determines whether real production analytics and session recording should fire.
 * Returns TRUE only when:
 * 1. process.env.NODE_ENV is 'production'
 * 2. Hostname is NOT localhost, 127.0.0.1, private LAN, or test preview.
 */
export const isProductionTrackingEnabled = (): boolean => {
  if (typeof window === 'undefined') {
    return process.env.NODE_ENV === 'production'
  }
  const hostname = window.location.hostname
  const isLocal =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.') ||
    hostname.endsWith('.local')

  return process.env.NODE_ENV === 'production' && !isLocal
}

// First-touch attribution helper
export interface AttributionData {
  firstLandingPage?: string
  referrer?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
  landingTime?: string
}

export const getAttributionData = (): AttributionData => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = sessionStorage.getItem('tp_attribution') || localStorage.getItem('tp_attribution')
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export const recordFirstTouch = (pathname: string, searchParams: URLSearchParams) => {
  if (typeof window === 'undefined') return
  try {
    const existing = sessionStorage.getItem('tp_attribution')
    if (!existing) {
      const data: AttributionData = {
        firstLandingPage: pathname,
        referrer: document.referrer || 'direct',
        utmSource: searchParams.get('utm_source') || undefined,
        utmMedium: searchParams.get('utm_medium') || undefined,
        utmCampaign: searchParams.get('utm_campaign') || undefined,
        utmTerm: searchParams.get('utm_term') || undefined,
        utmContent: searchParams.get('utm_content') || undefined,
        landingTime: new Date().toISOString(),
      }
      sessionStorage.setItem('tp_attribution', JSON.stringify(data))
      localStorage.setItem('tp_attribution', JSON.stringify(data))
    }
  } catch {}
}

// DataLayer Dispatcher Helper
export const pushDataLayer = (payload: Record<string, any>) => {
  if (typeof window !== 'undefined') {
    if (!isProductionTrackingEnabled()) {
      if (process.env.NODE_ENV === 'development') {
        console.log('📊 [Dev Mock dataLayer]', payload)
      }
      return
    }
    window.dataLayer = window.dataLayer || []
    window.dataLayer.push(payload)
  }
}

// Queue GA4 gtag events via dataLayer so events fired before gtag.js loads are never dropped
function sendGtagEvent(eventName: string, params: Record<string, any>) {
  if (typeof window === 'undefined') return
  window.dataLayer = window.dataLayer || []
  if (!window.gtag) {
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments)
    }
  }
  window.gtag('event', eventName, params)
}

// SPA Route Change Tracker Listener
function NavigationListener() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const lastTrackedUrl = useRef<string>('')

  useEffect(() => {
    if (!pathname) return
    const queryString = searchParams?.toString()
    const fullUrl = queryString ? `${pathname}?${queryString}` : pathname

    if (fullUrl === lastTrackedUrl.current) return
    lastTrackedUrl.current = fullUrl

    // Record First Touch & UTM attribution
    if (searchParams) {
      recordFirstTouch(pathname, searchParams)
    }

    if (!isProductionTrackingEnabled()) {
      if (process.env.NODE_ENV === 'development') {
        console.log('🧭 [Dev Mock Navigation]', fullUrl)
      }
      return
    }

    const attribution = getAttributionData()

    // Push GA4 page_view
    sendGtagEvent('page_view', {
      page_path: fullUrl,
      page_title: document.title,
      first_touch_landing: attribution.firstLandingPage,
      utm_source: attribution.utmSource,
      utm_campaign: attribution.utmCampaign,
    })

    // Push GTM dataLayer page view
    pushDataLayer({
      event: 'virtual_page_view',
      page_path: fullUrl,
      page_title: document.title,
      first_landing_page: attribution.firstLandingPage,
      referrer: document.referrer || 'direct',
      utm_source: attribution.utmSource,
      utm_medium: attribution.utmMedium,
      utm_campaign: attribution.utmCampaign,
    })

    // Meta Pixel PageView
    if (typeof window !== 'undefined' && window.fbq) {
      window.fbq('track', 'PageView')
    }
  }, [pathname, searchParams])

  return null
}

// E-Commerce Tracking Events
export const trackProductView = (product: {
  id?: string
  title: string
  handle?: string
  category?: string
  price: number
  currency?: string
  city?: string
}) => {
  if (!isProductionTrackingEnabled()) {
    if (process.env.NODE_ENV === 'development') {
      console.log('📊 [Dev Mock trackProductView]', product.title, product.price)
    }
    return
  }

  const attribution = getAttributionData()
  const currency = resolveTrackingCurrency(product.currency)

  // Google Analytics view_item
  sendGtagEvent('view_item', {
    currency,
    value: product.price,
    items: [{
      item_id: product.id || product.handle || product.title,
      item_name: product.title,
      item_category: product.category || 'Agra Petha',
      price: product.price,
    }],
    first_touch_landing: attribution.firstLandingPage,
  })

  // GTM DataLayer
  pushDataLayer({
    event: 'view_item',
    ecommerce: {
      currency,
      value: product.price,
      items: [{
        item_id: product.id || product.handle || product.title,
        item_name: product.title,
        item_category: product.category || 'Agra Petha',
        price: product.price,
      }],
    },
    viewing_city: product.city,
  })

  // Meta Pixel ViewContent
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'ViewContent', {
      content_name: product.title,
      content_ids: [product.id || product.handle || 'petha'],
      content_type: 'product',
      value: product.price,
      currency,
    })
  }
}

export const trackAddToCart = (item: {
  id?: string
  title: string
  price: number
  quantity: number
  currency?: string
  category?: string
}) => {
  if (!isProductionTrackingEnabled()) {
    if (process.env.NODE_ENV === 'development') {
      console.log('📊 [Dev Mock trackAddToCart]', item.title, item.price, 'qty:', item.quantity)
    }
    return
  }

  const totalValue = Number((item.price * item.quantity).toFixed(2))
  const attribution = getAttributionData()
  const currency = resolveTrackingCurrency(item.currency)

  // Google Analytics add_to_cart
  sendGtagEvent('add_to_cart', {
    currency,
    value: totalValue,
    items: [{
      item_id: item.id || item.title,
      item_name: item.title,
      item_category: item.category || 'Agra Petha',
      quantity: item.quantity,
      price: item.price,
    }],
    first_touch_landing: attribution.firstLandingPage,
  })

  // GTM DataLayer
  pushDataLayer({
    event: 'add_to_cart',
    ecommerce: {
      currency,
      value: totalValue,
      items: [{
        item_id: item.id || item.title,
        item_name: item.title,
        item_category: item.category || 'Agra Petha',
        quantity: item.quantity,
        price: item.price,
      }],
    },
  })

  // Meta Pixel AddToCart
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'AddToCart', {
      content_name: item.title,
      content_ids: [item.id || item.title],
      content_type: 'product',
      value: totalValue,
      currency,
    })
  }
}

export const trackBeginCheckout = (cart: {
  cartId?: string
  total: number
  currency?: string
  items: Array<{
    id?: string
    title: string
    quantity: number
    price: number
  }>
  coupon?: string
}) => {
  if (!isProductionTrackingEnabled()) {
    if (process.env.NODE_ENV === 'development') {
      console.log('📊 [Dev Mock trackBeginCheckout]', cart.total, 'items:', cart.items.length)
    }
    return
  }

  // Deduplicate begin_checkout per cart in the same session (cart page -> checkout page)
  if (cart.cartId && typeof window !== 'undefined') {
    try {
      const key = `tp_checkout_tracked_${cart.cartId}`
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {}
  }

  const attribution = getAttributionData()
  const currency = resolveTrackingCurrency(cart.currency)

  // Google Analytics begin_checkout
  sendGtagEvent('begin_checkout', {
    currency,
    value: cart.total,
    coupon: cart.coupon,
    items: cart.items.map((i) => ({
      item_id: i.id || i.title,
      item_name: i.title,
      item_category: 'Agra Petha',
      quantity: i.quantity,
      price: i.price,
    })),
    first_touch_landing: attribution.firstLandingPage,
    utm_source: attribution.utmSource,
    utm_campaign: attribution.utmCampaign,
  })

  // GTM DataLayer
  pushDataLayer({
    event: 'begin_checkout',
    ecommerce: {
      currency,
      value: cart.total,
      coupon: cart.coupon,
      items: cart.items.map((i) => ({
        item_id: i.id || i.title,
        item_name: i.title,
        item_category: 'Agra Petha',
        quantity: i.quantity,
        price: i.price,
      })),
    },
    attribution,
  })

  // Meta Pixel InitiateCheckout
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'InitiateCheckout', {
      value: cart.total,
      currency,
      num_items: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    })
  }
}

export const trackAddShippingInfo = (params: {
  cartId?: string
  value: number
  currency?: string
  shippingTier: string
  coupon?: string
  items: Array<{ id?: string; title: string; quantity: number; price: number }>
}) => {
  if (!isProductionTrackingEnabled()) return
  if (params.cartId && typeof window !== 'undefined') {
    try {
      const key = `tp_ship_tracked_${params.cartId}_${params.shippingTier}`
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {}
  }
  const currency = resolveTrackingCurrency(params.currency)
  const items = params.items.map((i) => ({
    item_id: i.id || i.title,
    item_name: i.title,
    item_category: 'Agra Petha',
    quantity: i.quantity,
    price: i.price,
  }))
  sendGtagEvent('add_shipping_info', {
    currency,
    value: params.value,
    coupon: params.coupon,
    shipping_tier: params.shippingTier,
    items,
  })
  pushDataLayer({
    event: 'add_shipping_info',
    ecommerce: { currency, value: params.value, coupon: params.coupon, shipping_tier: params.shippingTier, items },
  })
}

export const trackAddPaymentInfo = (params: {
  cartId?: string
  value: number
  currency?: string
  paymentType: string
  coupon?: string
  items: Array<{ id?: string; title: string; quantity: number; price: number }>
}) => {
  if (!isProductionTrackingEnabled()) return
  const currency = resolveTrackingCurrency(params.currency)
  const items = params.items.map((i) => ({
    item_id: i.id || i.title,
    item_name: i.title,
    item_category: 'Agra Petha',
    quantity: i.quantity,
    price: i.price,
  }))
  sendGtagEvent('add_payment_info', {
    currency,
    value: params.value,
    coupon: params.coupon,
    payment_type: params.paymentType,
    items,
  })
  pushDataLayer({
    event: 'add_payment_info',
    ecommerce: { currency, value: params.value, coupon: params.coupon, payment_type: params.paymentType, items },
  })
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'AddPaymentInfo', { value: params.value, currency })
  }
}

export function buildGa4PurchasePayload(transaction: {
  transaction_id: string
  value: number
  currency?: string
  shipping?: number
  coupon?: string
  items: Array<{
    item_id: string
    item_name: string
    category?: string
    quantity: number
    price: number
  }>
}) {
  return {
    transaction_id: transaction.transaction_id,
    value: Number(transaction.value || 0),
    currency: resolveTrackingCurrency(transaction.currency),
    shipping: Number(transaction.shipping || 0),
    ...(transaction.coupon ? { coupon: transaction.coupon } : {}),
    items: (transaction.items || []).map((i) => ({
      item_id: i.item_id,
      item_name: i.item_name,
      item_category: i.category || 'Agra Petha',
      quantity: Number(i.quantity || 1),
      price: Number(i.price || 0),
    })),
  }
}

export const trackPurchase = (transaction: {
  transaction_id: string
  value: number
  currency?: string
  shipping?: number
  coupon?: string
  items: Array<{
    item_id: string
    item_name: string
    category?: string
    quantity: number
    price: number
  }>
  city?: string
  state?: string
}) => {
  if (!isProductionTrackingEnabled()) {
    if (process.env.NODE_ENV === 'development') {
      console.log('📊 [Dev Mock trackPurchase]', transaction.transaction_id, transaction.value)
    }
    return
  }

  // Deduplicate client-side purchase across page refreshes
  if (transaction.transaction_id && typeof window !== 'undefined') {
    try {
      const key = `tp_purchase_tracked_${transaction.transaction_id}`
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {}
  }

  const attribution = getAttributionData()
  const payload = buildGa4PurchasePayload(transaction)

  // Google Analytics purchase
  sendGtagEvent('purchase', {
    ...payload,
    first_touch_landing: attribution.firstLandingPage,
    utm_source: attribution.utmSource,
    utm_campaign: attribution.utmCampaign,
    delivery_city: transaction.city,
  })

  // GTM DataLayer
  pushDataLayer({
    event: 'purchase',
    ecommerce: payload,
    attribution,
    customer_city: transaction.city,
    customer_state: transaction.state,
  })

  // Meta Pixel Purchase
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'Purchase', {
      value: payload.value,
      currency: payload.currency,
      content_type: 'product',
      content_ids: payload.items.map((i) => i.item_id),
      num_items: payload.items.reduce((sum, item) => sum + item.quantity, 0),
    })
  }
}

export const trackCityPageView = (cityName: string, region: string) => {
  if (!isProductionTrackingEnabled()) {
    return
  }

  pushDataLayer({
    event: 'city_page_view',
    city_name: cityName,
    city_region: region,
  })
}

// Master Analytics Scripts Component
export function GoogleAnalytics() {
  if (!isProductionTrackingEnabled()) {
    return null
  }

  const hasRealGtm = Boolean(GTM_ID && !GTM_ID.includes('XXXX'))
  const hasRealFbPixel = Boolean(FB_PIXEL_ID && FB_PIXEL_ID !== '123456789')

  return (
    <>
      <Suspense fallback={null}>
        <NavigationListener />
      </Suspense>

      {/* Google Tag Manager (when configured) */}
      {hasRealGtm && (
        <Script
          id="google-tag-manager"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
              new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
              j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
              'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
              })(window,document,'script','dataLayer','${GTM_ID}');
            `,
          }}
        />
      )}

      {/* Meta Pixel (when configured) */}
      {hasRealFbPixel && (
        <Script
          id="meta-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              'https://connect.facebook.net/en_US/fbevents.js');
              fbq('init', '${FB_PIXEL_ID}');
            `,
          }}
        />
      )}

      {/* Google Analytics 4 - gtag.js */}
      <Script
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_TRACKING_ID}`}
      />
      <Script
        id="google-analytics"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            window.gtag = window.gtag || function(){window.dataLayer.push(arguments);};
            window.gtag('js', new Date());
            window.gtag('config', '${GA_TRACKING_ID}', {
              send_page_view: false
            });
          `,
        }}
      />

      {/* Microsoft Clarity */}
      <Script
        id="microsoft-clarity"
        strategy="lazyOnload"
        dangerouslySetInnerHTML={{
          __html: `
            (function(c,l,a,r,i,t,y){
                c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
                t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
                y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "yacrhanzm7");
          `,
        }}
      />
    </>
  )
}

export default {
  GoogleAnalytics,
  trackProductView,
  trackAddToCart,
  trackBeginCheckout,
  trackAddShippingInfo,
  trackAddPaymentInfo,
  trackPurchase,
  trackCityPageView,
  getAttributionData,
  getGaClientId,
  resolveTrackingCurrency,
  buildGa4PurchasePayload,
  pushDataLayer,
  isProductionTrackingEnabled,
}