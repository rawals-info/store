import axios from "axios"

export interface DelhiveryShipmentInput {
  orderId: string
  orderDisplayId: string | number
  customerName: string
  address: string
  city: string
  state: string
  pin: string
  phone: string
  paymentMode: "Prepaid" | "COD"
  codAmount: number
  totalAmount: number
  productsDesc: string
  quantity: number
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
  shippingMode?: "Express" | "Surface"
  warehouseName?: string
}

export interface DelhiveryConfig {
  token: string
  baseUrl: string
  warehouseName: string
  mockMode: boolean
}

export function getDelhiveryConfig(): DelhiveryConfig & { originPin: string } {
  const token = (process.env.DELHIVERY_API_TOKEN || "").trim()
  const baseUrl = (process.env.DELHIVERY_BASE_URL || "https://track.delhivery.com").replace(/\/+$/, "")
  const warehouseName = (process.env.DELHIVERY_WAREHOUSE_NAME || "Taj Petha Agra").trim()
  const originPin = (process.env.DELHIVERY_ORIGIN_PIN || "282001").trim()
  const mockMode = process.env.DELHIVERY_MOCK_MODE === "true" || !token

  return { token, baseUrl, warehouseName, originPin, mockMode }
}

function getAuthHeaders(token: string) {
  return {
    Authorization: `Token ${token}`,
    Accept: "application/json",
  }
}

function sanitizePhone(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "")
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(2, 12)
  }
  return digits.slice(-10) || "9259418994"
}

/**
 * Create a consignment / manifest on Delhivery B2C Express API and receive an auto-assigned Waybill (AWB).
 */
export async function createDelhiveryShipment(input: DelhiveryShipmentInput) {
  const cfg = getDelhiveryConfig()

  if (cfg.mockMode) {
    const mockAwb = `DLVTEST${Date.now().toString().slice(-8)}`
    return {
      mock: true,
      waybill: mockAwb,
      tracking_url: `https://www.delhivery.com/track/package/${mockAwb}`,
      status: "Manifested (Mock)",
      raw: {
        success: true,
        packages: [{ waybill: mockAwb, status: "Success", refnum: String(input.orderDisplayId) }],
      },
    }
  }

  const cleanPin = (input.pin || "").replace(/\D/g, "").slice(0, 6)
  if (cleanPin.length !== 6) {
    throw new Error(`Invalid 6-digit destination pincode: "${input.pin}"`)
  }

  const payload = {
    shipments: [
      {
        name: input.customerName.slice(0, 100),
        add: input.address.slice(0, 250),
        pin: cleanPin,
        city: input.city || "",
        state: input.state || "",
        country: "India",
        phone: sanitizePhone(input.phone),
        order: `TP-${input.orderDisplayId}`,
        payment_mode: input.paymentMode,
        return_pin: "",
        return_city: "",
        return_phone: "",
        return_add: "",
        return_state: "",
        return_country: "",
        products_desc: (input.productsDesc || "Agra Petha & Sweets").slice(0, 200),
        hsn_code: "21069099",
        cod_amount: input.paymentMode === "COD" ? Math.max(0, Number(input.codAmount)).toFixed(2) : "0",
        order_date: new Date().toISOString().slice(0, 19),
        total_amount: Math.max(1, Number(input.totalAmount)).toFixed(2),
        seller_add: (process.env.DELHIVERY_SELLER_ADDRESS || "").trim(),
        seller_name: "Taj Petha Agra",
        seller_inv: `INV-${input.orderDisplayId}`,
        quantity: String(Math.max(1, input.quantity)),
        waybill: "",
        shipment_width: String(Math.max(1, input.breadthCm)),
        shipment_height: String(Math.max(1, input.heightCm)),
        shipment_length: String(Math.max(1, input.lengthCm)),
        weight: String(Math.max(100, input.weightGrams)),
        seller_gst_tin: (process.env.DELHIVERY_SELLER_GST || "").trim(),
        shipping_mode: input.shippingMode || "Express",
        address_type: "home",
      },
    ],
    pickup_location: {
      name: input.warehouseName || cfg.warehouseName,
    },
  }

  const formBody = new URLSearchParams({
    format: "json",
    data: JSON.stringify(payload),
  })

  const { data } = await axios.post(`${cfg.baseUrl}/api/cmu/create.json`, formBody.toString(), {
    headers: {
      ...getAuthHeaders(cfg.token),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    timeout: 15000,
  })

  const pkg = data?.packages?.[0]
  if (!data?.success || !pkg?.waybill || pkg?.status === "Fail") {
    const errMsg = pkg?.remarks?.join(", ") || data?.rmk || data?.error || "Delhivery shipment creation failed"
    throw new Error(errMsg)
  }

  return {
    mock: false,
    waybill: pkg.waybill as string,
    tracking_url: `https://www.delhivery.com/track/package/${pkg.waybill}`,
    status: pkg.status || "Manifested",
    raw: data,
  }
}

/**
 * Fetch packing slip / shipping label PDF link or package details for an AWB.
 */
export async function getDelhiveryPackingSlip(waybill: string) {
  const cfg = getDelhiveryConfig()

  if (cfg.mockMode) {
    return {
      mock: true,
      waybill,
      pdf_download_link: null,
      packages: [
        {
          wbn: waybill,
          oid: "TP-MOCK",
          name: "Test Customer",
          add: "Agra Test Address",
          pin: "282001",
          pt: "Prepaid",
          cod: 0,
        },
      ],
    }
  }

  const { data } = await axios.get(
    `${cfg.baseUrl}/api/p/packing_slip?wbns=${encodeURIComponent(waybill)}&pdf=true`,
    {
      headers: getAuthHeaders(cfg.token),
      timeout: 15000,
    }
  )

  const pkg = data?.packages?.[0]
  return {
    mock: false,
    waybill,
    pdf_download_link: pkg?.pdf_download_link || data?.pdf_download_link || null,
    packages: data?.packages || [],
    raw: data,
  }
}

/**
 * Schedule a Delhivery pickup request for packed shipments.
 */
export async function requestDelhiveryPickup(params: {
  pickupDate: string
  pickupTime: string
  expectedPackageCount: number
  pickupLocation?: string
}) {
  const cfg = getDelhiveryConfig()

  if (cfg.mockMode) {
    return {
      mock: true,
      pickup_id: `PICKUP-MOCK-${Date.now().toString().slice(-6)}`,
      incoming_center_name: cfg.warehouseName,
      pickup_date: params.pickupDate,
      pickup_time: params.pickupTime,
      expected_package_count: params.expectedPackageCount,
    }
  }

  try {
    const { data } = await axios.post(
      `${cfg.baseUrl}/fm/request/new/`,
      {
        pickup_location: params.pickupLocation || cfg.warehouseName,
        pickup_date: params.pickupDate,
        pickup_time: params.pickupTime,
        expected_package_count: params.expectedPackageCount,
      },
      {
        headers: {
          ...getAuthHeaders(cfg.token),
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    )

    if (data?.error || data?.success === false) {
      const msg = data?.error?.message || data?.message || "Delhivery pickup request failed"
      const err: any = new Error(msg)
      err.statusCode = 400
      throw err
    }

    return {
      mock: false,
      ...data,
    }
  } catch (err: any) {
    const respData = err?.response?.data
    const delhiveryMsg =
      respData?.error?.message ||
      respData?.message ||
      respData?.pr_exist ||
      (typeof respData === "string" ? respData : respData ? JSON.stringify(respData) : null)
    const wrapped: any = new Error(
      delhiveryMsg
        ? `Delhivery (${params.pickupLocation || cfg.warehouseName}): ${delhiveryMsg}`
        : err?.message || "Delhivery pickup request failed"
    )
    wrapped.statusCode = err?.response?.status || err?.statusCode || 500
    throw wrapped
  }
}

/**
 * Cancel a manifested Delhivery shipment before pickup.
 */
export async function cancelDelhiveryShipment(waybill: string) {
  const cfg = getDelhiveryConfig()

  if (cfg.mockMode) {
    return { mock: true, waybill, status: "Cancelled (Mock)" }
  }

  const { data } = await axios.post(
    `${cfg.baseUrl}/api/p/edit`,
    {
      waybill,
      cancellation: "true",
    },
    {
      headers: {
        ...getAuthHeaders(cfg.token),
        "Content-Type": "application/json",
      },
      timeout: 15000,
    }
  )

  if (data?.status === false || data?.error) {
    throw new Error(data?.remark || data?.error || "Failed to cancel Delhivery shipment")
  }

  return {
    mock: false,
    waybill,
    status: "Cancelled",
    raw: data,
  }
}

/**
 * Fetch live tracking scan history for a Delhivery AWB.
 */
export async function trackDelhiveryShipment(waybill: string) {
  const cfg = getDelhiveryConfig()

  if (cfg.mockMode) {
    return {
      mock: true,
      waybill,
      status: "Manifested (Mock)",
      status_location: "Agra Hub (Mock)",
      status_date: new Date().toISOString(),
      expected_delivery_date: null,
      scans: [
        {
          scan_type: "UD",
          scan_status: "Manifested",
          location: "Agra Dispatch Center",
          time: new Date().toISOString(),
          instructions: "Mock shipment ready for pickup",
        },
      ],
    }
  }

  const { data } = await axios.get(
    `${cfg.baseUrl}/api/v1/packages/json/?waybill=${encodeURIComponent(waybill)}`,
    {
      headers: getAuthHeaders(cfg.token),
      timeout: 15000,
    }
  )

  const shipment = data?.ShipmentData?.[0]?.Shipment
  if (!shipment) {
    return {
      mock: false,
      waybill,
      status: "Pending",
      status_location: "",
      status_date: null,
      expected_delivery_date: null,
      scans: [],
    }
  }

  const scans = (shipment.Scans || []).map((s: any) => ({
    scan_type: s?.ScanDetail?.ScanType || "",
    scan_status: s?.ScanDetail?.Scan || "",
    location: s?.ScanDetail?.ScannedLocation || "",
    time: s?.ScanDetail?.ScanDateTime || "",
    instructions: s?.ScanDetail?.Instructions || "",
  }))

  return {
    mock: false,
    waybill,
    status: shipment?.Status?.Status || "Unknown",
    status_location: shipment?.Status?.StatusLocation || "",
    status_date: shipment?.Status?.StatusDateTime || null,
    expected_delivery_date: shipment?.ExpectedDeliveryDate || null,
    scans,
  }
}

/**
 * Estimate Express Air ('E') vs Surface ('S') freight charges using Delhivery Kinko Invoice Charges API.
 * Uses max(actualWeight, volumetricWeight = L*B*H/5000 * 1000).
 */
export async function estimateDelhiveryRates(input: {
  destinationPin: string
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
  paymentMode: "Prepaid" | "COD"
}) {
  const cfg = getDelhiveryConfig()
  const volumetricGrams = Math.round(((input.lengthCm * input.breadthCm * input.heightCm) / 5000) * 1000)
  const chargeableGrams = Math.max(500, input.weightGrams, volumetricGrams)

  if (cfg.mockMode) {
    const slabs = Math.ceil(chargeableGrams / 500)
    return {
      mock: true,
      chargeable_grams: chargeableGrams,
      express: { total_amount: 68 + (slabs - 1) * 42, zone: "Mock", tat_days: 2 },
      surface: { total_amount: 49 + (slabs - 1) * 30, zone: "Mock", tat_days: 5 },
    }
  }

  const fetchRate = async (md: "E" | "S") => {
    const [chargeRes, tatRes] = await Promise.all([
      axios.get(`${cfg.baseUrl}/api/kinko/v1/invoice/charges/.json`, {
        params: {
          md,
          cgm: chargeableGrams,
          o_pin: cfg.originPin,
          d_pin: input.destinationPin,
          ss: "Delivered",
          pt: input.paymentMode,
        },
        headers: getAuthHeaders(cfg.token),
        timeout: 25000,
      }),
      axios
        .get(`${cfg.baseUrl}/api/dc/expected_tat`, {
          params: {
            origin_pin: cfg.originPin,
            destination_pin: input.destinationPin,
            mot: md,
            pdt: "B2C",
          },
          headers: getAuthHeaders(cfg.token),
          timeout: 15000,
        })
        .catch(() => ({ data: null })),
    ])

    const row = Array.isArray(chargeRes.data) ? chargeRes.data[0] : chargeRes.data
    const tatDays = tatRes?.data?.data?.tat ?? null
    return {
      total_amount: Number(row?.total_amount ?? 0),
      zone: row?.zone || "",
      tat_days: typeof tatDays === "number" ? tatDays : null,
      raw: row,
    }
  }

  const [express, surface] = await Promise.all([fetchRate("E"), fetchRate("S")])
  return {
    mock: false,
    chargeable_grams: chargeableGrams,
    express,
    surface,
  }
}

/**
 * Query Delhivery Pincode Serviceability API to check COD/Prepaid eligibility & ODA status.
 */
export async function checkDelhiveryPincode(pin: string): Promise<{
  checked: boolean
  serviceable: boolean
  cod_allowed: boolean
  prepaid_allowed: boolean
  is_oda: boolean
  remarks: string
}> {
  const cfg = getDelhiveryConfig()
  const cleanPin = (pin || "").replace(/\D/g, "").slice(0, 6)
  if (cfg.mockMode || cleanPin.length !== 6) {
    return {
      checked: false,
      serviceable: true,
      cod_allowed: true,
      prepaid_allowed: true,
      is_oda: false,
      remarks: "",
    }
  }

  try {
    const { data } = await axios.get(`${cfg.baseUrl}/c/api/pin-codes/json/`, {
      params: { filter_codes: cleanPin },
      headers: getAuthHeaders(cfg.token),
      timeout: 8000,
    })
    const pc = data?.delivery_codes?.[0]?.postal_code
    if (!pc) {
      return {
        checked: true,
        serviceable: false,
        cod_allowed: false,
        prepaid_allowed: false,
        is_oda: false,
        remarks: "Pincode not in Delhivery serviceable list",
      }
    }
    return {
      checked: true,
      serviceable: true,
      cod_allowed: pc.cod === "Y" || pc.cash === "Y",
      prepaid_allowed: pc.pre_paid === "Y",
      is_oda: pc.is_oda === "Y",
      remarks: pc.remarks || "",
    }
  } catch {
    return {
      checked: false,
      serviceable: true,
      cod_allowed: true,
      prepaid_allowed: true,
      is_oda: false,
      remarks: "",
    }
  }
}
