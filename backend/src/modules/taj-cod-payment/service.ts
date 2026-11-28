import { AbstractPaymentProvider, PaymentSessionStatus } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import axios from "axios"

export type TajCodOptions = {
  razorpay_key_id?: string
  razorpay_key_secret?: string
}

class TajCodPaymentProviderService extends AbstractPaymentProvider<TajCodOptions> {
  static identifier = "taj-cod"
  protected options_: TajCodOptions

  constructor(container: Record<string, unknown>, options: TajCodOptions) {
    super(container, options)
    this.options_ = options
  }

  private getRazorpayAuth(): string | null {
    const keyId =
      this.options_?.razorpay_key_id ||
      process.env.RAZORPAY_TEST_KEY_ID ||
      process.env.RAZORPAY_ID ||
      ""
    const keySecret =
      this.options_?.razorpay_key_secret ||
      process.env.RAZORPAY_TEST_KEY_SECRET ||
      process.env.RAZORPAY_SECRET ||
      ""
    if (!keyId || !keySecret) return null
    return Buffer.from(`${keyId}:${keySecret}`).toString("base64")
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const amount = Number(input.amount || 0)
    const mode = (input.data?.mode as string) || "full_cod"
    const cartId = (input.data?.cart_id as string) || input.context?.idempotency_key || "taj"

    if (mode === "partial_50") {
      const totalPaise = Math.round(amount * 100)
      const advancePaise = Math.max(100, Math.floor(totalPaise / 2))
      const codPaise = Math.max(0, totalPaise - advancePaise)
      const advanceAmount = advancePaise / 100
      const codBalance = codPaise / 100
      const auth = this.getRazorpayAuth()

      if (!auth) {
        throw new Error("Razorpay credentials are not configured for 50% Partial COD")
      }

      const { data: rzpOrder } = await axios.post(
        "https://api.razorpay.com/v1/orders",
        {
          amount: advancePaise,
          currency: (input.currency_code || "INR").toUpperCase(),
          receipt: `p50_${String(cartId).slice(-28)}`,
          notes: {
            cart_id: String(cartId),
            mode: "partial_50",
            advance_amount: String(advanceAmount),
            cod_balance_due: String(codBalance),
          },
        },
        {
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        }
      )

      return {
        id: rzpOrder.id,
        data: {
          mode: "partial_50",
          razorpayOrder: rzpOrder,
          advance_amount: advanceAmount,
          cod_amount: codBalance,
        },
      }
    }

    // Full COD
    return {
      id: `cod_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      data: {
        mode: "full_cod",
        advance_amount: 0,
        cod_amount: amount,
      },
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data = (input.data || {}) as Record<string, any>
    const mode = data.mode || "full_cod"

    if (mode === "partial_50") {
      const rzpOrderId = data.razorpayOrder?.id || data.id
      const auth = this.getRazorpayAuth()

      if (!rzpOrderId || !auth) {
        throw new Error("50% advance Razorpay order could not be verified.")
      }

      const { data: paymentsRes } = await axios.get(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(rzpOrderId)}/payments`,
        {
          headers: { Authorization: `Basic ${auth}` },
          timeout: 15000,
        }
      )
      const paid = (paymentsRes?.items || []).find(
        (p: any) => p.status === "captured" || p.status === "authorized"
      )
      if (!paid) {
        throw new Error("50% advance payment via Razorpay was not completed.")
      }

      return {
        status: PaymentSessionStatus.AUTHORIZED,
        data: {
          ...data,
          razorpay_payment_id: paid.id,
          advance_verified: true,
        },
      }
    }

    return {
      status: PaymentSessionStatus.AUTHORIZED,
      data: {
        ...data,
        mode: "full_cod",
      },
    }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    return { data: input.data || {} }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: input.data || {} }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data || {} }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    return { data: input.data || {} }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: input.data || {} }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    return { data: input.data || {} }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data = (input.data || {}) as Record<string, any>
    if (data.mode === "partial_50" && !data.advance_verified) {
      return { status: PaymentSessionStatus.PENDING, data }
    }
    return { status: PaymentSessionStatus.AUTHORIZED, data }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    return {
      action: "not_supported",
      data: {
        session_id: "",
        amount: 0,
      },
    }
  }
}

export default TajCodPaymentProviderService
