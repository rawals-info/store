"use client"

import { setAddressesSinglePage } from "@lib/actions/cart"
import { setShippingMethod, initiatePaymentSession, placeOrder, updateCheckoutOptions, getCheckoutSettings } from "@lib/data/cart"
import { isStripe as isStripeFunc, paymentInfoMap, isPaypal as isPaypalFunc, isRazorpay as isRazorpayFunc } from "@lib/constants"
import { formatIndianPrice } from "@lib/util/money"
import { HttpTypes } from "@medusajs/types"
import { RadioGroup, Radio } from "@headlessui/react"
import Input from "@modules/common/components/input"
import MedusaRadio from "@modules/common/components/radio"
import PaymentContainer, { StripeCardContainer } from "@modules/checkout/components/payment-container"
import PayPalContainer from "@modules/checkout/components/paypal-container"
import ErrorMessage from "@modules/checkout/components/error-message"
import { useState, useEffect, useCallback } from "react"
import Image from "next/image"
import Link from "next/link"
import { MapPin, CreditCard, Check, ArrowRight, ShieldCheck, Lock, Sparkles, Truck, Phone, Mail, User, Building, QrCode, Zap, AlertCircle } from "lucide-react"
import { useRazorpay, RazorpayOrderOptions } from "react-razorpay"
import AddressAutocomplete from "@modules/common/components/address-autocomplete"
import { usePromotion } from "@lib/context/promotion-context"

interface UnifiedCheckoutFormProps {
  cart: HttpTypes.StoreCart
  customer: HttpTypes.StoreCustomer | null
  availableShippingMethods: HttpTypes.StoreCartShippingOption[]
  availablePaymentMethods: any[]
}

export default function UnifiedCheckoutForm({
  cart,
  customer,
  availableShippingMethods,
  availablePaymentMethods,
}: UnifiedCheckoutFormProps) {
  // Form states
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPinLoading, setIsPinLoading] = useState(false)
  const [searchAddress, setSearchAddress] = useState(cart?.shipping_address?.address_1 || "")
  const [error, setError] = useState<string | null>(null)
  const { threshold, isThresholdMet } = usePromotion()

  // Whitelisted Admin / Tester Account for Zero-Payment Order Testing (Strictly single email)
  const TESTER_EMAILS = [
    "sidrawal1200@gmail.com",
  ]
  const isAuthorizedTester = Boolean(
    customer?.email && TESTER_EMAILS.includes(customer.email.toLowerCase().trim())
  )

  // Customer Name State (Unified Full Name)
  const initialFullName = [
    cart?.shipping_address?.first_name || customer?.first_name || "",
    cart?.shipping_address?.last_name || customer?.last_name || "",
  ].filter(Boolean).join(" ")

  const [fullName, setFullName] = useState(initialFullName)
  const [email, setEmail] = useState(cart?.email || customer?.email || "")

  // Address states
  const [autoFields, setAutoFields] = useState({
    address_1: cart?.shipping_address?.address_1 || "",
    address_2: cart?.shipping_address?.address_2 || "",
    city: cart?.shipping_address?.city || "",
    postal_code: cart?.shipping_address?.postal_code || "",
    province: cart?.shipping_address?.province || "",
    phone: cart?.shipping_address?.phone || customer?.phone || "+91",
  })

  // Shipping methods filter
  const shippingMethods = availableShippingMethods
    ?.filter((sm: any) => sm.service_zone?.fulfillment_set?.type !== "pickup")
    ?.filter((sm: any) => sm.name.toLowerCase() !== "express shipping")

  const [selectedShippingMethod, setSelectedShippingMethod] = useState(
    cart.shipping_methods?.at(-1)?.shipping_option_id || shippingMethods?.[0]?.id || ""
  )

  // Payment states
  const initialProvider =
    cart.payment_collection?.payment_sessions?.[0]?.provider_id ||
    availablePaymentMethods?.find((pm: any) => isRazorpayFunc(pm.id) || isStripeFunc(pm.id) || pm.id === "pp_system_default")?.id ||
    availablePaymentMethods?.[0]?.id ||
    "pp_system_default"

  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(initialProvider)
  const [paymentSplitMode, setPaymentSplitMode] = useState<"prepaid" | "partial_50" | "full_cod">(
    ((cart?.metadata as any)?.payment_split_mode as any) || "prepaid"
  )
  const [transitProtection, setTransitProtection] = useState<boolean>(
    Boolean((cart?.metadata as any)?.transit_protection)
  )
  const [isUpdatingOptions, setIsUpdatingOptions] = useState(false)
  const [waOtpRequired, setWaOtpRequired] = useState(false)
  const [waOtpInput, setWaOtpInput] = useState("")
  const [waOtpSending, setWaOtpSending] = useState(false)
  const [waOtpVerifying, setWaOtpVerifying] = useState(false)
  const [waOtpCooldown, setWaOtpCooldown] = useState(0)
  const [waOtpVerified, setWaOtpVerified] = useState(false)
  const [waOtpMessage, setWaOtpMessage] = useState<string | null>(null)
  const [waOtpError, setWaOtpError] = useState<string | null>(null)
  const [checkoutSettings, setCheckoutSettings] = useState({
    prepaid_enabled: true,
    prepaid_discount_percent: 5,
    partial_cod_enabled: true,
    full_cod_enabled: true,
    cod_fee_amount: 99,
    transit_protection_enabled: true,
    transit_protection_percent: 2,
  })
  const [cardComplete, setCardComplete] = useState(false)
  const [cardBrand, setCardBrand] = useState<string | null>(null)
  const [cartUpdated, setCartUpdated] = useState(cart)

  // Razorpay Hook
  const { Razorpay } = useRazorpay()

  useEffect(() => {
    setCartUpdated(cart)
  }, [cart])

  const syncCheckoutOptions = useCallback(
    async (mode: "prepaid" | "partial_50" | "full_cod", protection: boolean) => {
      if (!cart?.id) return
      setError(null)
      setIsUpdatingOptions(true)
      try {
        const res = await updateCheckoutOptions({
          cartId: cart.id,
          paymentMode: mode,
          transitProtection: protection,
        })
        if (res?.error) {
          if (mode === "full_cod" && res.require_whatsapp_otp) {
            setWaOtpRequired(true)
            setWaOtpMessage("Verify your mobile number via WhatsApp OTP to enable 100% Cash on Delivery.")
            return
          }
          const friendlyMsg =
            res.status === 403 || res.error.toLowerCase().includes("forbidden")
              ? "Full Cash on Delivery is unavailable for this phone/address. Please select 50% Advance or 100% Online Prepaid."
              : res.error
          if (mode === "full_cod") {
            setError(friendlyMsg)
            setPaymentSplitMode("partial_50")
            setSelectedPaymentMethod("pp_taj-cod_taj-cod")
          }
          return
        }
        if (res?.cart) {
          setCartUpdated(res.cart)
          setWaOtpRequired(false)
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("cartUpdated", { detail: { cart: res.cart } }))
          }
        }
      } catch (err: any) {
        const rawMsg = err?.message || err?.toString?.() || "Unable to apply selected payment option."
        if (mode === "full_cod" && rawMsg.toLowerCase().includes("whatsapp otp")) {
          setWaOtpRequired(true)
          setWaOtpMessage("Verify your mobile number via WhatsApp OTP to enable 100% Cash on Delivery.")
          return
        }
        const friendlyMsg =
          err?.status === 403 || rawMsg.toLowerCase().includes("forbidden")
            ? "Full Cash on Delivery is unavailable for this phone/address. Please select 50% Advance or 100% Online Prepaid."
            : rawMsg
        if (mode === "full_cod") {
          setError(friendlyMsg)
          setPaymentSplitMode("partial_50")
          setSelectedPaymentMethod("pp_taj-cod_taj-cod")
        }
        console.error("Failed to sync checkout options:", err)
      } finally {
        setIsUpdatingOptions(false)
      }
    },
    [cart?.id]
  )

  useEffect(() => {
    setWaOtpVerified(false)
    setWaOtpInput("")
    setWaOtpError(null)
  }, [autoFields.phone])

  useEffect(() => {
    if (waOtpCooldown <= 0) return
    const t = setTimeout(() => setWaOtpCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => clearTimeout(t)
  }, [waOtpCooldown])

  const handleSendWaOtp = async () => {
    const rawPhone = autoFields.phone || cart?.shipping_address?.phone || ""
    const digits = rawPhone.replace(/\D/g, "")
    const phone10 = digits.length >= 10 ? digits.slice(-10) : ""
    if (!cart?.id || phone10.length !== 10 || !/^[6-9]\d{9}$/.test(phone10)) {
      setWaOtpError("Please enter a valid 10-digit mobile number in Contact Details above first.")
      return
    }
    setWaOtpSending(true)
    setError(null)
    setWaOtpError(null)
    setWaOtpMessage(null)
    try {
      const baseUrl = (process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
      const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
      const res = await fetch(`${baseUrl}/store/carts/${cart.id}/whatsapp-otp/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(pubKey ? { "x-publishable-api-key": pubKey } : {}),
        },
        body: JSON.stringify({ phone: rawPhone }),
      })
      const data = await res.json()
      if (!res.ok) {
        setWaOtpError(data?.error || "Could not send WhatsApp OTP.")
        if (data?.cooldownSeconds) setWaOtpCooldown(Number(data.cooldownSeconds))
        if (data?.fallbackRequired) {
          setError(data?.error || "WhatsApp OTP unavailable. Switched to 50% Advance.")
          setPaymentSplitMode("partial_50")
          syncCheckoutOptions("partial_50", transitProtection)
        }
      } else {
        setWaOtpCooldown(Number(data?.cooldownSeconds || 60))
        setWaOtpMessage("4-digit OTP sent to your WhatsApp. Valid for 10 minutes.")
      }
    } catch {
      setWaOtpError("WhatsApp verification unavailable. Please use 50% Advance or Prepaid.")
    } finally {
      setWaOtpSending(false)
    }
  }

  const handleVerifyWaOtp = async () => {
    const phone = autoFields.phone || cart?.shipping_address?.phone || ""
    if (!cart?.id || !phone || waOtpInput.trim().length !== 4) {
      setWaOtpError("Enter the 4-digit OTP from WhatsApp.")
      return
    }
    setWaOtpVerifying(true)
    setError(null)
    setWaOtpError(null)
    try {
      const baseUrl = (process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
      const pubKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
      const res = await fetch(`${baseUrl}/store/carts/${cart.id}/whatsapp-otp/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(pubKey ? { "x-publishable-api-key": pubKey } : {}),
        },
        body: JSON.stringify({ phone, otp: waOtpInput.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setWaOtpError(data?.error || "Invalid OTP.")
      } else {
        setWaOtpVerified(true)
        setWaOtpRequired(false)
        setWaOtpError(null)
        setWaOtpMessage("Mobile verified via WhatsApp.")
        await syncCheckoutOptions("full_cod", transitProtection)
      }
    } catch {
      setWaOtpError("Verification failed. Please try again.")
    } finally {
      setWaOtpVerifying(false)
    }
  }

  useEffect(() => {
    getCheckoutSettings()
      .then((s) => {
        if (s) setCheckoutSettings(s)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (cart?.id && !(cart?.metadata as any)?.payment_split_mode) {
      syncCheckoutOptions("prepaid", false)
    }
  }, [cart?.id, (cart?.metadata as any)?.payment_split_mode, syncCheckoutOptions])

  useEffect(() => {
    const handleCartUpdate = (e: CustomEvent) => {
      if (e.detail?.cart) {
        setCartUpdated(e.detail.cart)
      }
    }
    window.addEventListener("cartUpdated" as any, handleCartUpdate)
    return () => window.removeEventListener("cartUpdated" as any, handleCartUpdate)
  }, [])

  // Listen for resyncCheckoutOptions from DiscountCode / item updates
  useEffect(() => {
    const onResync = () => {
      syncCheckoutOptions(paymentSplitMode, transitProtection)
    }
    window.addEventListener("resyncCheckoutOptions", onResync)
    return () => window.removeEventListener("resyncCheckoutOptions", onResync)
  }, [paymentSplitMode, transitProtection, syncCheckoutOptions])

  // Keep cartUpdated in sync when server revalidates cart prop (e.g. coupon or item change)
  useEffect(() => {
    if (cart) {
      setCartUpdated(cart)
    }
  }, [cart])

  const productItemsSubtotal = (cartUpdated?.items || [])
    .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
    .reduce((sum: number, i: any) => sum + Number(i.unit_price || 0) * Number(i.quantity || 1), 0)
  const currentItemsSubtotal = (cartUpdated?.item_subtotal ?? (cartUpdated?.subtotal ?? 0))
  const currentDiscount = cartUpdated?.discount_total || 0
  const currentNetItemsTotal = Math.max(0, currentItemsSubtotal - currentDiscount)
  const isFreeShippingUnlocked = isThresholdMet(currentNetItemsTotal)

  // Live shipping calculation (preserving system fee shipping methods like cod_fee & transit_protection)
  const handleShippingMethodChange = (methodId: string) => {
    setSelectedShippingMethod(methodId)
    const activeShippingOption = shippingMethods?.find((m: any) => m.id === methodId)
    const defaultRate = Number(activeShippingOption?.amount ?? 59)
    const shippingAmount = isFreeShippingUnlocked ? 0 : defaultRate
    const existingSystemFees = (cartUpdated?.shipping_methods || []).filter((m: any) =>
      ["cod_fee", "transit_protection"].includes(m?.data?.type)
    )
    const systemFeeSum = existingSystemFees.reduce(
      (sum: number, m: any) => sum + Number(m.amount || 0),
      0
    )
    const netTotal = currentNetItemsTotal + shippingAmount + systemFeeSum

    const liveUpdatedCart: HttpTypes.StoreCart = {
      ...cartUpdated,
      shipping_subtotal: shippingAmount + systemFeeSum,
      shipping_total: shippingAmount + systemFeeSum,
      total: netTotal,
      shipping_methods: [
        {
          id: methodId,
          shipping_option_id: methodId,
          amount: shippingAmount,
          name: activeShippingOption?.name || "Standard Shipping",
        } as any,
        ...existingSystemFees,
      ],
    }
    setCartUpdated(liveUpdatedCart)
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cartUpdated", { detail: { cart: liveUpdatedCart } }))
    }
  }

  useEffect(() => {
    if (shippingMethods?.length === 1 && !selectedShippingMethod) {
      handleShippingMethodChange(shippingMethods[0].id)
    }
  }, [shippingMethods, selectedShippingMethod, isFreeShippingUnlocked])

  // Phone Formatter
  const formatPhoneNumber = (value: string) => {
    let cleaned = value.replace(/[^\d+]/g, "")
    if (!cleaned.startsWith("+91")) {
      if (cleaned.startsWith("91")) {
        cleaned = "+" + cleaned
      } else if (cleaned.startsWith("+")) {
        cleaned = "+91" + cleaned.slice(1)
      } else {
        cleaned = "+91" + cleaned
      }
    }
    const digitsOnly = cleaned.slice(3).replace(/\D/g, "")
    const limitedDigits = digitsOnly.slice(0, 10)
    return "+91" + (limitedDigits ? " " + limitedDigits : "")
  }

  // Instant PIN Code Autofill
  const handlePinCodeChange = async (pin: string) => {
    const cleanPin = pin.replace(/\D/g, "").slice(0, 6)
    setAutoFields((prev) => ({ ...prev, postal_code: cleanPin }))

    if (cleanPin.length === 6) {
      setIsPinLoading(true)
      try {
        const res = await fetch(`https://api.postalpincode.in/pincode/${cleanPin}`)
        const data = await res.json()
        if (data?.[0]?.Status === "Success" && data[0]?.PostOffice?.length > 0) {
          const po = data[0].PostOffice[0]
          setAutoFields((prev) => ({
            ...prev,
            postal_code: cleanPin,
            city: po.District || po.Block || po.Circle || prev.city,
            province: po.State || prev.province,
          }))
          // Clear error
          setFormErrors((prev) => {
            const updated = { ...prev }
            delete updated["postal_code"]
            delete updated["city"]
            delete updated["province"]
            return updated
          })
        }
      } catch (err) {
        console.error("PIN lookup error:", err)
      } finally {
        setIsPinLoading(false)
      }
    }
  }

  // Validation
  const validateForm = () => {
    const errors: Record<string, string> = {}

    if (!fullName.trim()) {
      errors["fullName"] = "Please enter your full name"
    }

    if (!email.trim() || !/\S+@\S+\.\S+/.test(email)) {
      errors["email"] = "Please enter a valid email for order tracking"
    }

    const phoneDigits = autoFields.phone.replace(/\D/g, "")
    if (!phoneDigits || phoneDigits.length < 10) {
      errors["phone"] = "Please enter a valid 10-digit mobile number"
    }

    if (!autoFields.postal_code || !/^\d{6}$/.test(autoFields.postal_code)) {
      errors["postal_code"] = "Please enter a valid 6-digit PIN code"
    }

    if (!autoFields.address_1.trim()) {
      errors["address_1"] = "Please enter your house/flat no. and street address"
    }

    if (!autoFields.city.trim()) {
      errors["city"] = "Please enter your city"
    }

    if (!autoFields.province.trim()) {
      errors["province"] = "Please enter your state"
    }

    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }

  // Handle Payment Method Switch
  const handlePaymentMethodChange = async (providerId: string) => {
    setSelectedPaymentMethod(providerId)
    setError(null)
    try {
      const response = await initiatePaymentSession(cartUpdated, {
        provider_id: providerId,
      })
      if (response?.payment_collection) {
        setCartUpdated((prev: any) => ({
          ...prev,
          payment_collection: response.payment_collection,
        }))
      }
    } catch (err: any) {
      console.error("Payment session initialization error:", err)
    }
  }

  // Primary 1-Tap Checkout Handler
  const handleExpressCheckout = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setError(null)

    if (!validateForm()) {
      // Scroll to top of form
      const el = document.getElementById("checkout-form-top")
      if (el) el.scrollIntoView({ behavior: "smooth" })
      return
    }

    setIsSubmitting(true)

    try {
      // Split full name into first and last name
      const nameParts = fullName.trim().split(" ")
      const firstName = nameParts[0] || "Customer"
      const lastName = nameParts.slice(1).join(" ") || nameParts[0] || "Customer"

      // 1. Build and Submit Address
      const formData = new FormData()
      formData.append("email", email.trim())
      formData.append("shipping_address.first_name", firstName)
      formData.append("shipping_address.last_name", lastName)
      formData.append("shipping_address.address_1", autoFields.address_1.trim())
      formData.append("shipping_address.address_2", autoFields.address_2.trim())
      formData.append("shipping_address.city", autoFields.city.trim())
      formData.append("shipping_address.province", autoFields.province.trim())
      formData.append("shipping_address.postal_code", autoFields.postal_code.trim())
      formData.append("shipping_address.phone", autoFields.phone.trim())
      formData.append("shipping_address.country_code", "in")

      formData.append("billing_address.first_name", firstName)
      formData.append("billing_address.last_name", lastName)
      formData.append("billing_address.address_1", autoFields.address_1.trim())
      formData.append("billing_address.address_2", autoFields.address_2.trim())
      formData.append("billing_address.city", autoFields.city.trim())
      formData.append("billing_address.province", autoFields.province.trim())
      formData.append("billing_address.postal_code", autoFields.postal_code.trim())
      formData.append("billing_address.phone", autoFields.phone.trim())
      formData.append("billing_address.country_code", "in")

      if (selectedShippingMethod) {
        formData.append("shipping_method_id", selectedShippingMethod)
      }

      await setAddressesSinglePage(formData)

      // 2. Ensure Delivery Shipping Method is Persisted in DB (ignore optimistic client preview)
      const shippingOptionToAttach = selectedShippingMethod || shippingMethods?.[0]?.id || ""
      const persistedDeliveryMethod = (cart?.shipping_methods || []).find(
        (sm: any) => !["cod_fee", "transit_protection"].includes(sm?.data?.type)
      )
      if (!shippingOptionToAttach && !persistedDeliveryMethod) {
        throw new Error("No shipping method available for this address. Please refresh and try again.")
      }
      if (shippingOptionToAttach && persistedDeliveryMethod?.shipping_option_id !== shippingOptionToAttach) {
        await setShippingMethod({
          cartId: cartUpdated.id,
          shippingMethodId: shippingOptionToAttach,
        })
      }

      // 2b. Sync 3-Tier Payment & Protection Options
      let latestCartRes: any = null
      try {
        latestCartRes = await updateCheckoutOptions({
          cartId: cartUpdated.id,
          paymentMode: paymentSplitMode,
          transitProtection,
        })
      } catch (optErr: any) {
        const rawMsg = optErr?.message || ""
        if (optErr?.status === 403 || rawMsg.toLowerCase().includes("forbidden")) {
          setError("Full Cash on Delivery is unavailable for this phone/address. Switched to 50% Advance — please confirm.")
          setPaymentSplitMode("partial_50")
          setSelectedPaymentMethod("pp_taj-cod_taj-cod")
          setIsSubmitting(false)
          return
        }
      }
      const activeCart = latestCartRes?.cart || cartUpdated

      const targetProviderId =
        selectedPaymentMethod === "pp_system_default"
          ? "pp_system_default"
          : paymentSplitMode === "prepaid"
          ? initialProvider
          : "pp_taj-cod_taj-cod"

      // 3. Initiate Payment Session
      const sessionRes = await initiatePaymentSession(activeCart, {
        provider_id: targetProviderId,
        data:
          targetProviderId === "pp_taj-cod_taj-cod"
            ? { mode: paymentSplitMode, cart_id: activeCart.id }
            : undefined,
      })

      const paymentSession =
        sessionRes?.payment_collection?.payment_sessions?.find((s: any) => s.provider_id === targetProviderId) ||
        sessionRes?.payment_collection?.payment_sessions?.[0]

      // 4. Trigger Payment Gateway (Full Prepaid or 50% Partial COD Advance via Razorpay)
      const shouldOpenRazorpay =
        selectedPaymentMethod !== "pp_system_default" &&
        (paymentSplitMode === "prepaid" || paymentSplitMode === "partial_50")

      if (shouldOpenRazorpay) {
        const orderData = (paymentSession?.data as any) || {}
        const razorpayOrderId = orderData?.razorpayOrder?.id || orderData?.id || orderData?.order_id

        if (!razorpayOrderId) {
          // Fallback direct place order
          await placeOrder()
          return
        }

        const unlockScroll = () => {
          if (typeof document !== "undefined") {
            document.body.style.overflow = ""
            document.body.style.position = ""
            document.body.style.height = ""
            document.body.style.width = ""
            document.documentElement.style.overflow = ""
            document.documentElement.style.position = ""
            document.documentElement.style.height = ""
          }
        }

        const origin = typeof window !== "undefined" ? window.location.origin : ""
        const countryCode = activeCart?.shipping_address?.country_code?.toLowerCase() || "in"
        const callbackUrl = origin
          ? `${origin}/api/payment/razorpay-callback?cart_id=${activeCart.id}&country_code=${countryCode}`
          : undefined

        const activeTotal = Number((activeCart as any)?.total ?? finalPayAmount)
        const rzpAmountPaise =
          paymentSplitMode === "partial_50"
            ? Math.round((Number(orderData?.advance_amount) || Math.floor(Math.round(activeTotal * 100) / 2) / 100) * 100)
            : Math.round(activeTotal * 100)

        const itemsSummary = (activeCart?.items || [])
          .filter((i: any) => !["cod_fee", "transit_protection"].includes(i?.metadata?.type))
          .map((i: any) => `${i.title}${i.variant_title ? ` (${i.variant_title})` : ""} x${i.quantity}`)
          .join(", ")
          .slice(0, 220)

        const options: RazorpayOrderOptions = {
          key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_TEST_KEY_ID || "",
          callback_url: paymentSplitMode === "prepaid" ? callbackUrl : undefined,
          redirect: paymentSplitMode === "prepaid",
          amount: rzpAmountPaise,
          order_id: razorpayOrderId,
          currency: "INR",
          name: "Taj Petha Agra",
          description:
            paymentSplitMode === "partial_50"
              ? `50% Advance: ${itemsSummary || "Fresh Agra Sweets"}`.slice(0, 250)
              : `Taj Petha: ${itemsSummary || "Fresh Agra Sweets Order"}`.slice(0, 250),
          image: "https://tajpetha.in/logo.webp",
          notes: {
            cart_id: activeCart.id,
            customer_name: fullName.trim().slice(0, 100),
            customer_phone: autoFields.phone.trim().slice(0, 30),
            customer_email: email.trim().slice(0, 100),
            shipping_city_pin: `${autoFields.city.trim()} - ${autoFields.postal_code.trim()}`.slice(0, 100),
            items: itemsSummary || "Agra Sweets",
            payment_mode:
              paymentSplitMode === "partial_50"
                ? `50% Advance (COD Balance ₹${Number(orderData?.cod_amount || Math.ceil(finalPayAmount / 2))})`
                : "100% Prepaid",
          } as any,
          modal: {
            backdropclose: true,
            escape: true,
            handleback: true,
            confirm_close: false,
            ondismiss: () => {
              setIsSubmitting(false)
              unlockScroll()
              setTimeout(unlockScroll, 50)
              setTimeout(unlockScroll, 300)
            },
            animation: true,
          },
          handler: async () => {
            setIsSubmitting(true)
            await placeOrder().catch((err) => {
              setError("Payment received. Finalizing your order...")
              setIsSubmitting(false)
              unlockScroll()
            })
          },
          prefill: {
            name: fullName.trim(),
            email: email.trim(),
            contact: autoFields.phone.trim(),
          },
          theme: {
            color: "#059669",
          },
        }

        const rzp = new Razorpay(options)
        rzp.open()
        // Ensure state is released once popup opens
        setIsSubmitting(false)

        rzp.on("payment.failed", function (resp: any) {
          setError(resp?.error?.description || "Payment was not completed. Please try again.")
          setIsSubmitting(false)
          unlockScroll()
        })
      } else {
        await placeOrder().catch((err) => {
          setError(err?.message || "Could not place order. Please try again.")
          setIsSubmitting(false)
        })
      }
    } catch (err: any) {
      console.error("Express checkout error:", err)
      setError(err?.message || "An unexpected error occurred. Please verify your details.")
      setIsSubmitting(false)
    }
  }

  const selectedShippingOption = shippingMethods?.find((m: any) => m.id === selectedShippingMethod) || shippingMethods?.[0]
  const currentShippingPrice = isFreeShippingUnlocked ? 0 : Number(selectedShippingOption?.amount ?? 0)
  const feeShippingAmount = (cartUpdated?.shipping_methods || [])
    .filter((m: any) => ["cod_fee", "transit_protection"].includes(m?.data?.type))
    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0)
  const hasCodFeeMethod = (cartUpdated?.shipping_methods || []).some(
    (m: any) => m?.data?.type === "cod_fee"
  )
  const finalPayAmount = currentNetItemsTotal + currentShippingPrice + feeShippingAmount
  const backendSplitMatches = (cartUpdated?.metadata as any)?.payment_split_mode === paymentSplitMode
  const partialAdvanceDisplay = backendSplitMatches
    ? Number((cartUpdated?.metadata as any)?.advance_paid ?? Math.floor(finalPayAmount / 2))
    : Math.floor(finalPayAmount / 2)
  const partialCodDisplay = backendSplitMatches
    ? Number((cartUpdated?.metadata as any)?.cod_balance_due ?? Math.ceil(finalPayAmount / 2))
    : Math.ceil(finalPayAmount / 2)
  const fullCodDisplay =
    paymentSplitMode === "full_cod" && !hasCodFeeMethod
      ? finalPayAmount + Number(checkoutSettings.cod_fee_amount || 0)
      : finalPayAmount

  return (
    <div className="w-full font-jakarta text-slate-800 space-y-6" id="checkout-form-top">

      {/* EXPRESS CHECKOUT CONTAINER */}
      <div className="bg-white rounded-3xl border border-amber-200/60 p-5 sm:p-8 lg:p-10 shadow-xs space-y-8">

        {/* Header with Security Badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-6 border-b border-slate-100">
          <div>
            <h1 className="font-cormorant text-3xl sm:text-4xl font-bold text-slate-900 leading-tight">
              Delivery &amp; Payment
            </h1>
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-slate-600 bg-amber-50/80 px-3.5 py-2 rounded-2xl border border-amber-200/60 self-start sm:self-auto">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span>256-Bit SSL Encrypted</span>
          </div>
        </div>

        <form onSubmit={handleExpressCheckout} className="space-y-8">

          {/* SECTION 1: Customer Contact Info */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-petha-amber text-white font-bold text-xs flex items-center justify-center">1</span>
              <h2 className="font-cormorant text-2xl font-bold text-slate-900">
                Contact Details
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    name="fullName"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value)
                      if (formErrors["fullName"]) {
                        setFormErrors((prev) => ({ ...prev, fullName: "" }))
                      }
                    }}
                    placeholder="Enter your full name"
                    className={`w-full pl-10 pr-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all ${formErrors["fullName"]
                        ? "border-rose-400 focus:border-rose-500 ring-2 ring-rose-100"
                        : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                      }`}
                  />
                </div>
                {formErrors["fullName"] && (
                  <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {formErrors["fullName"]}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Mobile Number <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    name="phone"
                    value={autoFields.phone}
                    onChange={(e) => {
                      const formatted = formatPhoneNumber(e.target.value)
                      setAutoFields((prev) => ({ ...prev, phone: formatted }))
                      if (formErrors["phone"]) {
                        setFormErrors((prev) => ({ ...prev, phone: "" }))
                      }
                    }}
                    placeholder="+91 98765 43210"
                    className={`w-full pl-10 pr-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all font-mono font-medium ${formErrors["phone"]
                        ? "border-rose-400 focus:border-rose-500 ring-2 ring-rose-100"
                        : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                      }`}
                  />
                </div>
                {formErrors["phone"] && (
                  <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {formErrors["phone"]}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Email Address <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  name="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (formErrors["email"]) {
                      setFormErrors((prev) => ({ ...prev, email: "" }))
                    }
                  }}
                  placeholder="yourname@gmail.com"
                  className={`w-full pl-10 pr-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all ${formErrors["email"]
                      ? "border-rose-400 focus:border-rose-500 ring-2 ring-rose-100"
                      : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                    }`}
                />
              </div>
              {formErrors["email"] && (
                <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> {formErrors["email"]}
                </p>
              )}
            </div>
          </div>

          {/* SECTION 2: Shipping Address & Smart PIN code & Google Autocomplete */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-petha-amber text-white font-bold text-xs flex items-center justify-center">2</span>
                <h2 className="font-cormorant text-2xl font-bold text-slate-900">
                  Delivery Address
                </h2>
              </div>
              <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-petha-amber" />
                <span>Nationwide Delivery</span>
              </span>
            </div>

            {/* Google Places Address Autocomplete Bar */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                🔍 Search Location (Google Places)
              </label>
              <AddressAutocomplete
                label="Search locality, apartment, building, or area"
                value={searchAddress}
                name="search_address"
                onChange={(e) => setSearchAddress(e.target.value)}
                onSelect={(details) => {
                  setSearchAddress(details.address_1)
                  setAutoFields((prev) => ({
                    ...prev,
                    address_1: details.address_1 || prev.address_1,
                    city: details.city || prev.city,
                    province: details.province || prev.province,
                    postal_code: details.postal_code || prev.postal_code,
                  }))
                  setFormErrors((prev) => {
                    const updated = { ...prev }
                    delete updated["address_1"]
                    delete updated["city"]
                    delete updated["province"]
                    delete updated["postal_code"]
                    return updated
                  })
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  PIN Code <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={autoFields.postal_code}
                    onChange={(e) => handlePinCodeChange(e.target.value)}
                    placeholder="e.g. 282001"
                    className={`w-full px-4 py-3 rounded-2xl bg-white border text-sm font-jakarta font-mono font-bold tracking-wider focus:outline-none transition-all ${formErrors["postal_code"]
                        ? "border-rose-400 ring-2 ring-rose-100"
                        : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                      }`}
                  />
                  {isPinLoading && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      <div className="w-4 h-4 border-2 border-petha-amber border-t-transparent rounded-full animate-spin" />
                    </div>
                  )}
                </div>
                {formErrors["postal_code"] && (
                  <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {formErrors["postal_code"]}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  City / District <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={autoFields.city}
                  onChange={(e) => {
                    setAutoFields({ ...autoFields, city: e.target.value })
                    if (formErrors["city"]) {
                      setFormErrors((prev) => ({ ...prev, city: "" }))
                    }
                  }}
                  placeholder="e.g. Agra / New Delhi"
                  className={`w-full px-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all font-medium ${formErrors["city"]
                      ? "border-rose-400 ring-2 ring-rose-100"
                      : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                    }`}
                />
                {formErrors["city"] && (
                  <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {formErrors["city"]}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  State <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={autoFields.province}
                  onChange={(e) => {
                    setAutoFields({ ...autoFields, province: e.target.value })
                    if (formErrors["province"]) {
                      setFormErrors((prev) => ({ ...prev, province: "" }))
                    }
                  }}
                  placeholder="e.g. Uttar Pradesh"
                  className={`w-full px-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all font-medium ${formErrors["province"]
                      ? "border-rose-400 ring-2 ring-rose-100"
                      : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                    }`}
                />
                {formErrors["province"] && (
                  <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {formErrors["province"]}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                House No., Building &amp; Street <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={autoFields.address_1}
                onChange={(e) => {
                  setAutoFields({ ...autoFields, address_1: e.target.value })
                  if (formErrors["address_1"]) {
                    setFormErrors((prev) => ({ ...prev, address_1: "" }))
                  }
                }}
                placeholder="Flat / House No., Apartment name, Street or Area"
                className={`w-full px-4 py-3 rounded-2xl bg-white border text-sm font-jakarta focus:outline-none transition-all ${formErrors["address_1"]
                    ? "border-rose-400 ring-2 ring-rose-100"
                    : "border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100"
                  }`}
              />
              {formErrors["address_1"] && (
                <p className="text-rose-500 text-xs font-semibold mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> {formErrors["address_1"]}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Landmark (Optional)
              </label>
              <input
                type="text"
                value={autoFields.address_2}
                onChange={(e) => setAutoFields({ ...autoFields, address_2: e.target.value })}
                placeholder="Near Temple / Metro Station / Landmark"
                className="w-full px-4 py-3 rounded-2xl bg-white border border-slate-200 hover:border-amber-300 focus:border-petha-amber focus:ring-2 focus:ring-amber-100 text-sm font-jakarta focus:outline-none transition-all"
              />
            </div>
          </div>

          {/* SECTION 3: Delivery Speed Selection */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-petha-amber text-white font-bold text-xs flex items-center justify-center">3</span>
              <h2 className="font-cormorant text-2xl font-bold text-slate-900">
                Delivery Option
              </h2>
            </div>

            <div className="space-y-2.5">
              {shippingMethods?.map((method: any) => {
                const isSelected = method.id === selectedShippingMethod
                return (
                  <div
                    key={method.id}
                    onClick={() => handleShippingMethodChange(method.id)}
                    className={`flex items-center justify-between p-4 rounded-2xl border transition-all cursor-pointer ${isSelected
                        ? "border-2 border-petha-amber bg-amber-50/70 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${isSelected ? "border-petha-amber bg-petha-amber ring-2 ring-amber-100" : "border-slate-300 bg-white"}`}>
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                      <div>
                        <span className="font-jakarta font-bold text-slate-900 text-sm block">
                          Express Delivery
                        </span>
                        <span className="text-xs text-slate-500 font-jakarta">
                          Fast and fresh dispatch across India
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-sm text-slate-900">
                      {isFreeShippingUnlocked ? "FREE" : (Number(method.amount || 0) === 0 ? "FREE" : `₹${formatIndianPrice(method.amount || 0)}`)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* SECTION 4: Upfront Visual Payment Methods (Razorpay & UPI) */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-petha-amber text-white font-bold text-xs flex items-center justify-center">4</span>
                <h2 className="font-cormorant text-2xl font-bold text-slate-900">
                  Payment Method
                </h2>
              </div>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                100% Safe &amp; Encrypted
              </span>
            </div>

            <div className="space-y-3">
              {/* OPTION 1: 100% Full Online Prepaid (5% Extra OFF) */}
              <div
                onClick={() => {
                  setSelectedPaymentMethod(initialProvider)
                  setPaymentSplitMode("prepaid")
                  syncCheckoutOptions("prepaid", transitProtection)
                }}
                className={`p-5 rounded-2xl border-2 transition-all cursor-pointer space-y-3.5 ${
                  selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "prepaid"
                    ? "border-emerald-600 bg-emerald-50/40 shadow-xs"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <div className={`mt-1 w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                      selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "prepaid"
                        ? "border-emerald-600 bg-emerald-600 ring-2 ring-emerald-200/60"
                        : "border-slate-300 bg-white"
                    }`}>
                      {selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "prepaid" && (
                        <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-jakarta font-bold text-slate-900 text-sm sm:text-base">
                          Pay 100% Online (UPI, Cards &amp; NetBanking)
                        </span>
                        <span className="text-[10px] font-bold text-white bg-emerald-600 px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
                          Recommended · Extra {checkoutSettings.prepaid_discount_percent}% OFF
                        </span>
                        <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-300">
                          Save ₹{Math.max(1, Math.round(productItemsSubtotal * (checkoutSettings.prepaid_discount_percent / 100)))} Extra
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-jakarta">
                        Pay via Google Pay, PhonePe, Paytm or Cards. Unlock an instant <strong>extra {checkoutSettings.prepaid_discount_percent}% Prepaid Bonus</strong> + <strong>Priority 24h Agra Air Dispatch</strong> + ₹0 COD fees.
                      </p>
                    </div>
                  </div>
                </div>

                {/* SVG Logo Row */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/payment-icons/upi.svg" alt="UPI" width={36} height={14} className="h-3.5 w-auto object-contain" />
                  </div>
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/Google_Pay_Logo.svg" alt="Google Pay" width={40} height={16} className="h-4 w-auto object-contain" />
                  </div>
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/Paytm_Logo.svg" alt="Paytm" width={38} height={14} className="h-3 w-auto object-contain" />
                  </div>
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/payment-icons/visaa.svg" alt="Visa" width={28} height={12} className="h-3 w-auto object-contain" />
                  </div>
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/payment-icons/mastercard.svg" alt="Mastercard" width={24} height={14} className="h-3.5 w-auto object-contain" />
                  </div>
                  <div className="h-7 px-2 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center">
                    <Image src="/payment-icons/razorpay.svg" alt="Razorpay" width={48} height={14} className="h-3 w-auto object-contain" />
                  </div>
                </div>
              </div>

              {/* OPTION 2: 50% Advance + 50% Cash on Delivery */}
              {checkoutSettings.partial_cod_enabled && (
              <div
                onClick={() => {
                  setSelectedPaymentMethod("pp_taj-cod_taj-cod")
                  setPaymentSplitMode("partial_50")
                  syncCheckoutOptions("partial_50", transitProtection)
                }}
                className={`p-5 rounded-2xl border-2 transition-all cursor-pointer space-y-2 ${
                  selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "partial_50"
                    ? "border-petha-amber bg-amber-50/60 shadow-xs"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div className={`mt-1 w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                    selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "partial_50"
                      ? "border-petha-amber bg-petha-amber ring-2 ring-amber-200/60"
                      : "border-slate-300 bg-white"
                  }`}>
                    {selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "partial_50" && (
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                    )}
                  </div>
                  <div className="space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-jakarta font-bold text-slate-900 text-sm sm:text-base">
                        50% Advance + 50% Cash on Delivery
                      </span>
                      <span className="text-[10px] font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300 uppercase tracking-wider">
                        Popular · ₹0 COD Fee
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 font-jakarta">
                      Pay <strong>50% online now</strong> to confirm fresh handcrafted Agra dispatch, and pay the remaining <strong>50% via Cash/UPI</strong> at delivery.
                    </p>
                  </div>
                </div>
              </div>
              )}

              {/* OPTION 3: 100% Cash on Delivery */}
              {checkoutSettings.full_cod_enabled && (
              <div
                onClick={() => {
                  setSelectedPaymentMethod("pp_taj-cod_taj-cod")
                  setPaymentSplitMode("full_cod")
                  syncCheckoutOptions("full_cod", transitProtection)
                }}
                className={`p-5 rounded-2xl border-2 transition-all cursor-pointer space-y-2 ${
                  selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "full_cod"
                    ? "border-slate-800 bg-slate-50 shadow-xs"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div className={`mt-1 w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                    selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "full_cod"
                      ? "border-slate-800 bg-slate-800 ring-2 ring-slate-300"
                      : "border-slate-300 bg-white"
                  }`}>
                    {selectedPaymentMethod !== "pp_system_default" && paymentSplitMode === "full_cod" && (
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                    )}
                  </div>
                  <div className="space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-jakarta font-bold text-slate-900 text-sm sm:text-base">
                        100% Cash on Delivery (Full COD)
                      </span>
                      <span className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-300 uppercase tracking-wider">
                        +₹{checkoutSettings.cod_fee_amount} COD Fee
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 font-jakarta">
                      Pay full order amount at your doorstep. Includes a non-refundable <strong>₹{checkoutSettings.cod_fee_amount} COD handling fee</strong>. <em>Tip: Choose 50% Advance for ₹0 fee, or Full Online to save {checkoutSettings.prepaid_discount_percent}%!</em>
                    </p>
                  </div>
                </div>

                {paymentSplitMode === "full_cod" && waOtpVerified && (
                  <div className="mt-2 pt-2 border-t border-slate-200/80 flex items-center gap-2 text-xs font-semibold text-emerald-700">
                    <span>✓ Mobile number verified on WhatsApp</span>
                  </div>
                )}

                {waOtpRequired && !waOtpVerified && paymentSplitMode === "full_cod" && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-800">
                        {waOtpMessage || "Confirm your mobile number via WhatsApp OTP"}
                      </p>
                      {(autoFields.phone || cart?.shipping_address?.phone) && (
                        <span className="text-[11px] font-mono text-slate-500">
                          {autoFields.phone || cart?.shipping_address?.phone}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSendWaOtp}
                        disabled={waOtpSending || waOtpCooldown > 0}
                        className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        {waOtpSending
                          ? "Sending..."
                          : waOtpCooldown > 0
                          ? `Resend in ${waOtpCooldown}s`
                          : "Send WhatsApp OTP"}
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={4}
                        value={waOtpInput}
                        onChange={(e) => setWaOtpInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                        placeholder="4-digit OTP"
                        className="w-28 px-3 py-2 text-xs font-mono tracking-widest border border-slate-300 rounded-lg bg-[#FAF8F5] focus:bg-white focus:outline-none focus:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyWaOtp}
                        disabled={waOtpVerifying || waOtpInput.length !== 4}
                        className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        {waOtpVerifying ? "Verifying..." : "Verify"}
                      </button>
                    </div>
                    {waOtpError && (
                      <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {waOtpError}
                      </p>
                    )}
                  </div>
                )}
              </div>
              )}

              {/* Transit Damage & Protection Guarantee Opt-In */}
              {checkoutSettings.transit_protection_enabled && (
              <div
                onClick={() => {
                  const nextVal = !transitProtection
                  setTransitProtection(nextVal)
                  syncCheckoutOptions(paymentSplitMode, nextVal)
                }}
                className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                  transitProtection
                    ? "border-emerald-500 bg-emerald-50/70"
                    : "border-amber-200/80 bg-amber-50/30 hover:border-amber-300"
                }`}
              >
                <input
                  type="checkbox"
                  checked={transitProtection}
                  onChange={() => {}}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <div className="flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-jakarta font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Add Transit Damage &amp; Protection Guarantee (+{checkoutSettings.transit_protection_percent}%)*
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-700">
                      +₹{Math.max(10, Math.round(currentNetItemsTotal * (checkoutSettings.transit_protection_percent / 100)))}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 font-jakarta mt-0.5">
                    Covers carrier-verified physical damage or transit loss, subject to courier claim approval &amp; settlement timelines.{" "}
                    <Link
                      href="/terms"
                      target="_blank"
                      onClick={(e) => e.stopPropagation()}
                      className="text-amber-800 underline font-medium"
                    >
                      *T&amp;C apply
                    </Link>
                  </p>
                </div>
              </div>
              )}

              {/* Admin Whitelisted Test Order / COD Card (Strictly visible ONLY to logged-in whitelisted admins) */}
              {isAuthorizedTester && (
                <div
                  onClick={() => handlePaymentMethodChange("pp_system_default")}
                  className={`p-5 rounded-2xl border-2 transition-all cursor-pointer space-y-2 ${
                    selectedPaymentMethod === "pp_system_default"
                      ? "border-amber-600 bg-amber-50/90 shadow-sm"
                      : "border-amber-200/80 bg-white hover:border-amber-400"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5">
                      <div className={`mt-1 w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                        selectedPaymentMethod === "pp_system_default"
                          ? "border-amber-600 bg-amber-600 ring-2 ring-amber-200/60"
                          : "border-slate-300 bg-white"
                      }`}>
                        {selectedPaymentMethod === "pp_system_default" && (
                          <div className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-jakarta font-bold text-slate-900 text-sm sm:text-base">
                            🧪 Admin Test Order / Cash on Delivery
                          </span>
                          <span className="text-[10px] font-bold text-amber-900 bg-amber-200/80 px-2 py-0.5 rounded-full uppercase tracking-wider">
                            Tester Whitelisted ({customer?.email})
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 font-jakarta mt-0.5">
                          Places a real test order with instant confirmation and real Brevo email dispatch without gateway fees or card popups.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <ErrorMessage error={error} />

          {/* SOLID HIGH-CONVERTING 1-TAP PAY BUTTON */}
          <div className="pt-2 space-y-3">
            <button
              type="submit"
              disabled={
                isSubmitting ||
                isUpdatingOptions ||
                (paymentSplitMode === "full_cod" && waOtpRequired && !waOtpVerified)
              }
              className={`w-full h-14 sm:h-15 rounded-2xl text-white font-jakarta font-bold text-base sm:text-lg shadow-md hover:shadow-lg active:scale-[0.99] transition-all duration-200 cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                selectedPaymentMethod === "pp_system_default"
                  ? "bg-amber-600 hover:bg-amber-700 active:bg-amber-800"
                  : paymentSplitMode === "full_cod"
                  ? "bg-slate-900 hover:bg-slate-800"
                  : "bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800"
              }`}
            >
              {isSubmitting || isUpdatingOptions ? (
                <div className="flex items-center gap-2.5">
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{isUpdatingOptions ? "Updating Order Total..." : "Processing Order..."}</span>
                </div>
              ) : selectedPaymentMethod === "pp_system_default" ? (
                <>
                  <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-200" />
                  <span>Confirm Admin Test Order (Zero Payment) →</span>
                </>
              ) : paymentSplitMode === "partial_50" ? (
                <>
                  <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>
                    Pay ₹{formatIndianPrice(partialAdvanceDisplay)} Now (₹{formatIndianPrice(partialCodDisplay)} on Delivery) →
                  </span>
                </>
              ) : paymentSplitMode === "full_cod" ? (
                waOtpRequired && !waOtpVerified ? (
                  <>
                    <Truck className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span>Verify WhatsApp OTP Above to Place COD Order (₹{formatIndianPrice(fullCodDisplay)})</span>
                  </>
                ) : (
                  <>
                    <Truck className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span>Place COD Order (₹{formatIndianPrice(fullCodDisplay)} on Delivery) →</span>
                  </>
                )
              ) : (
                <>
                  <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>Pay ₹{formatIndianPrice(finalPayAmount)} Now (5% Extra Saved!) →</span>
                </>
              )}
            </button>

            {/* Legal Consent Disclaimer */}
            <p className="text-center text-[11px] text-slate-500 leading-normal pt-1.5 px-2 font-jakarta">
              By clicking Pay, you agree to our{" "}
              <Link href="/terms" target="_blank" className="text-amber-800 underline hover:text-amber-900 font-medium">
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link href="/returns" target="_blank" className="text-amber-800 underline hover:text-amber-900 font-medium">
                Perishable Goods &amp; Transit Policy
              </Link>
              .
            </p>

            {/* Trust and Safety Footer Strip */}
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-slate-500 pt-1">
              <span className="flex items-center gap-1 text-emerald-700" title="Packages insured against transit damage or loss">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Transit Insured Delivery*
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                🌱 100% Pure Vegetarian
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                🛡️ FSSAI Reg. 22725113001738
              </span>
            </div>
          </div>

        </form>
      </div>

      {/* STICKY BOTTOM CHECKOUT BAR FOR MOBILE */}
      <div className="sm:hidden fixed inset-x-0 bottom-0 z-50 bg-white border-t border-slate-200/90 p-3 px-4 shadow-[0_-6px_25px_rgba(0,0,0,0.08)] flex items-center justify-between gap-3">
        <div>
          <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block font-jakarta">Total Amount</span>
          <span className="font-mono text-xl font-extrabold text-slate-900">
            ₹{formatIndianPrice(finalPayAmount)}
          </span>
        </div>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => handleExpressCheckout()}
          className="flex-1 max-w-[210px] h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-jakarta font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-75"
        >
          {isSubmitting ? (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <>
              <Lock className="w-3.5 h-3.5" />
              <span>Pay ₹{formatIndianPrice(finalPayAmount)} →</span>
            </>
          )}
        </button>
      </div>

    </div>
  )
}