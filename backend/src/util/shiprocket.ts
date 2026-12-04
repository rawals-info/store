import axios from "axios"

export interface ShiprocketConfig {
  baseUrl: string
  email: string
  password: string
  pickupLocation: string
  originPin: string
  mockMode: boolean
}

export function getShiprocketConfig(): ShiprocketConfig {
  const email = (process.env.SHIPROCKET_API_EMAIL || "").trim()
  const password = (process.env.SHIPROCKET_API_PASSWORD || "").trim()
  const baseUrl = (process.env.SHIPROCKET_BASE_URL || "https://apiv2.shiprocket.in").replace(/\/+$/, "")
  const pickupLocation = (process.env.SHIPROCKET_PICKUP_LOCATION || "Home").trim()
  const originPin = (process.env.SHIPROCKET_ORIGIN_PIN || process.env.DELHIVERY_ORIGIN_PIN || "282010").trim()
  const mockMode = process.env.SHIPROCKET_MOCK_MODE === "true" || !email || !password
  return { baseUrl, email, password, pickupLocation, originPin, mockMode }
}

let cachedToken: { token: string; expiresAt: number } | null = null

export async function getShiprocketToken(forceRefresh = false): Promise<string> {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) return "mock-shiprocket-token"

  if (!forceRefresh && cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token
  }

  const { data } = await axios.post(
    `${cfg.baseUrl}/v1/external/auth/login`,
    { email: cfg.email, password: cfg.password },
    { headers: { "Content-Type": "application/json" }, timeout: 15000 }
  )

  if (!data?.token) {
    throw new Error(data?.message || "Shiprocket authentication failed")
  }

  // Shiprocket JWTs are valid for 10 days; cache for 8 days
  cachedToken = {
    token: data.token,
    expiresAt: Date.now() + 8 * 24 * 60 * 60 * 1000,
  }
  return data.token
}

async function srRequest<T = any>(
  method: "GET" | "POST",
  path: string,
  body?: unknown
): Promise<T> {
  const cfg = getShiprocketConfig()
  const doCall = async (token: string) =>
    axios.request<T>({
      method,
      url: `${cfg.baseUrl}${path}`,
      data: body,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      timeout: 15000,
    })

  try {
    const token = await getShiprocketToken()
    const res = await doCall(token)
    return res.data
  } catch (err: any) {
    if (err?.response?.status === 401) {
      const freshToken = await getShiprocketToken(true)
      const res = await doCall(freshToken)
      return res.data
    }
    const respData = err?.response?.data
    const msg =
      respData?.message ||
      (typeof respData?.errors === "object" ? JSON.stringify(respData.errors) : null) ||
      err?.message ||
      "Shiprocket API error"
    const wrapped: any = new Error(msg)
    wrapped.statusCode = err?.response?.status || 500
    throw wrapped
  }
}

export interface ShiprocketCourierRate {
  courier_company_id: number
  courier_name: string
  rate: number
  freight_charge: number
  cod_charges: number
  etd: string
  estimated_delivery_days: string
  is_surface: boolean
  rating: number
}

export async function getShiprocketRates(params: {
  deliveryPin: string
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
  cod: boolean
}) {
  const cfg = getShiprocketConfig()
  const volGrams = Math.ceil((params.lengthCm * params.breadthCm * params.heightCm) / 5)
  const chargeableGrams = Math.max(params.weightGrams, volGrams, 100)
  const weightKg = Number(Math.max(0.1, chargeableGrams / 1000).toFixed(2))

  if (cfg.mockMode) {
    return {
      mock: true,
      chargeable_grams: chargeableGrams,
      couriers: [
        {
          courier_company_id: 1,
          courier_name: "Blue Dart Air (Mock)",
          rate: 128,
          freight_charge: 128,
          cod_charges: params.cod ? 30 : 0,
          etd: "2-3 days",
          estimated_delivery_days: "3",
          is_surface: false,
          rating: 4.7,
        },
        {
          courier_company_id: 10,
          courier_name: "Delhivery Air (Mock)",
          rate: 98,
          freight_charge: 98,
          cod_charges: params.cod ? 25 : 0,
          etd: "4-5 days",
          estimated_delivery_days: "5",
          is_surface: false,
          rating: 4.3,
        },
      ] as ShiprocketCourierRate[],
    }
  }

  const qs = new URLSearchParams({
    pickup_postcode: cfg.originPin,
    delivery_postcode: params.deliveryPin,
    weight: String(weightKg),
    length: String(Math.max(1, Math.round(params.lengthCm))),
    breadth: String(Math.max(1, Math.round(params.breadthCm))),
    height: String(Math.max(1, Math.round(params.heightCm))),
    cod: params.cod ? "1" : "0",
  })

  const data = await srRequest<any>("GET", `/v1/external/courier/serviceability/?${qs.toString()}`)
  const list: ShiprocketCourierRate[] = (data?.data?.available_courier_companies || [])
    .map((c: any) => ({
      courier_company_id: Number(c.courier_company_id),
      courier_name: String(c.courier_name || "Courier"),
      rate: Number(c.rate || 0),
      freight_charge: Number(c.freight_charge || c.rate || 0),
      cod_charges: Number(c.cod_charges || 0),
      etd: String(c.etd || ""),
      estimated_delivery_days: String(c.estimated_delivery_days || ""),
      is_surface: Boolean(c.is_surface),
      rating: Number(c.rating || 0),
    }))
    .sort((a: ShiprocketCourierRate, b: ShiprocketCourierRate) => a.rate - b.rate)

  return {
    mock: false,
    chargeable_grams: chargeableGrams,
    couriers: list,
  }
}

export interface ShiprocketShipmentInput {
  orderId: string
  orderDisplayId: string | number
  orderDateIso?: string
  customerName: string
  email: string
  address: string
  city: string
  state: string
  pin: string
  phone: string
  paymentMode: "Prepaid" | "COD"
  codAmount: number
  totalAmount: number
  items: { name: string; sku: string; units: number; selling_price: number }[]
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
  courierId?: number
  pickupLocation?: string
}

export async function createShiprocketShipment(input: ShiprocketShipmentInput) {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) {
    const mockAwb = `SRMOCK${Date.now().toString().slice(-8)}`
    return {
      mock: true,
      sr_order_id: Number(Date.now().toString().slice(-8)),
      shipment_id: Number(Date.now().toString().slice(-8)) + 1,
      waybill: mockAwb,
      courier_name: "Shiprocket Mock Courier",
      tracking_url: `https://shiprocket.co/tracking/${mockAwb}`,
      status: "Manifested",
    }
  }

  const nameParts = input.customerName.trim().split(/\s+/)
  const firstName = nameParts[0] || "Customer"
  const lastName = nameParts.slice(1).join(" ") || "."
  const orderDate = (input.orderDateIso ? new Date(input.orderDateIso) : new Date())
    .toISOString()
    .slice(0, 16)
    .replace("T", " ")

  const subTotal =
    input.paymentMode === "COD"
      ? Number(Math.max(1, input.codAmount).toFixed(2))
      : Number(Math.max(1, input.totalAmount).toFixed(2))

  const orderRes = await srRequest<any>("POST", "/v1/external/orders/create/adhoc", {
    order_id: `TP-${input.orderDisplayId}-${Date.now().toString().slice(-4)}`,
    order_date: orderDate,
    pickup_location: input.pickupLocation || cfg.pickupLocation,
    billing_customer_name: firstName,
    billing_last_name: lastName,
    billing_address: input.address || "India",
    billing_city: input.city || "Agra",
    billing_pincode: input.pin,
    billing_state: input.state || "Uttar Pradesh",
    billing_country: "India",
    billing_email: input.email || "orders@tajpetha.in",
    billing_phone: input.phone.replace(/\D/g, "").slice(-10) || "9999999999",
    shipping_is_billing: true,
    order_items: input.items.length > 0 ? input.items : [{ name: "Agra Petha", sku: "TAJ-1", units: 1, selling_price: subTotal }],
    payment_method: input.paymentMode === "COD" ? "COD" : "Prepaid",
    sub_total: subTotal,
    length: Math.max(1, Math.round(input.lengthCm)),
    breadth: Math.max(1, Math.round(input.breadthCm)),
    height: Math.max(1, Math.round(input.heightCm)),
    weight: Number(Math.max(0.1, input.weightGrams / 1000).toFixed(2)),
  })

  if (!orderRes?.shipment_id) {
    throw new Error(orderRes?.message || "Shiprocket order creation failed (no shipment_id)")
  }

  const awbPayload: Record<string, any> = { shipment_id: orderRes.shipment_id }
  if (input.courierId) awbPayload.courier_id = input.courierId

  const awbRes = await srRequest<any>("POST", "/v1/external/courier/assign/awb", awbPayload)
  const awbData = awbRes?.response?.data
  if (!awbData?.awb_code) {
    throw new Error(
      awbRes?.message ||
        awbRes?.response?.data?.awb_assign_error ||
        `Shiprocket order #${orderRes.order_id} created, but AWB assignment failed (check Shiprocket wallet balance)`
    )
  }

  return {
    mock: false,
    sr_order_id: Number(orderRes.order_id),
    shipment_id: Number(orderRes.shipment_id),
    waybill: String(awbData.awb_code),
    courier_name: String(awbData.courier_name || "Shiprocket"),
    tracking_url: `https://shiprocket.co/tracking/${awbData.awb_code}`,
    status: "AWB Assigned",
  }
}

export async function getShiprocketLabel(shipmentId: number | string) {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) return { mock: true, label_url: null }
  const data = await srRequest<any>("POST", "/v1/external/courier/generate/label", {
    shipment_id: [Number(shipmentId)],
  })
  return { mock: false, label_url: data?.label_url || null, raw: data }
}

export async function requestShiprocketPickup(shipmentId: number | string) {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) return { mock: true, pickup_status: 1, message: "Mock pickup scheduled" }
  const data = await srRequest<any>("POST", "/v1/external/courier/generate/pickup", {
    shipment_id: [Number(shipmentId)],
  })
  return { mock: false, ...data }
}

export async function trackShiprocketShipment(waybill: string) {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) {
    return {
      mock: true,
      waybill,
      status: "In Transit",
      status_location: "Agra Hub",
      expected_delivery_date: null as string | null,
      scans: [{ scan_status: "Picked Up", location: "Agra", time: new Date().toISOString() }],
    }
  }
  const data = await srRequest<any>(
    "GET",
    `/v1/external/courier/track/awb/${encodeURIComponent(waybill)}`
  )
  const td = data?.tracking_data || {}
  const track = td?.shipment_track?.[0] || {}
  const scans = (td?.shipment_track_activities || []).map((a: any) => ({
    scan_status: a["sr-status-label"] || a.activity || "",
    location: a.location || "",
    time: a.date || "",
  }))
  return {
    mock: false,
    waybill,
    status: track.current_status || (td.shipment_status === 7 ? "Delivered" : "In Transit"),
    status_location: scans[0]?.location || track.destination || "",
    expected_delivery_date: td?.etd || track?.edd || null,
    scans,
  }
}

export async function cancelShiprocketOrder(srOrderId: number | string) {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) return { mock: true, cancelled: true }
  const data = await srRequest<any>("POST", "/v1/external/orders/cancel", {
    ids: [Number(srOrderId)],
  })
  return { mock: false, cancelled: true, raw: data }
}

export async function getShiprocketWalletBalance(): Promise<number | null> {
  const cfg = getShiprocketConfig()
  if (cfg.mockMode) return 0
  try {
    const data = await srRequest<any>("GET", "/v1/external/account/details/wallet-balance")
    const raw = data?.data?.balance_amount ?? data?.balance_amount ?? data?.balance
    const num = Number(raw)
    return Number.isFinite(num) ? num : null
  } catch {
    return null
  }
}
