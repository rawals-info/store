import { HttpTypes } from "@medusajs/types"
import { convertToLocale } from "@lib/util/money"
import { CreditCard, CheckCircle2, ShieldCheck, Banknote } from "lucide-react"

type PaymentDetailsProps = {
  order: HttpTypes.StoreOrder
}

const PaymentDetails = ({ order }: PaymentDetailsProps) => {
  const payment = order.payment_collections?.[0]?.payments?.[0]
  const meta = (order.metadata || {}) as Record<string, any>
  const splitMode = meta.payment_split_mode as string | undefined
  const isFullCOD = splitMode === "full_cod" || (!splitMode && payment?.provider_id?.startsWith("pp_system_default"))
  const isPartialCOD = splitMode === "partial_50"
  const isCaptured = (order as any).payment_status === "captured" || (payment as any)?.status === "captured"
  const advancePaid = Number(meta.advance_paid ?? (isFullCOD ? 0 : payment?.amount ?? order.total ?? 0))
  const codBalanceDue = Number(meta.cod_balance_due ?? (isFullCOD ? order.total ?? 0 : 0))

  return (
    <div className="p-4 rounded-2xl bg-emerald-50/40 border border-emerald-200/60 text-xs font-jakarta space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-bold text-slate-900 uppercase tracking-wider text-[11px]">
          {isFullCOD || isPartialCOD ? <Banknote className="w-4 h-4 text-amber-700" /> : <CreditCard className="w-4 h-4 text-emerald-700" />}
          <span>
            {isPartialCOD
              ? "50% Advance + 50% COD"
              : isFullCOD
              ? "Cash on Delivery"
              : "Online Payment (UPI / Cards)"}
          </span>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
            isFullCOD || isPartialCOD
              ? "bg-amber-100 text-amber-900 border border-amber-300"
              : "bg-emerald-100 text-emerald-900 border border-emerald-300"
          }`}
        >
          {isPartialCOD
            ? "50% Paid · 50% COD"
            : isFullCOD
            ? "To Be Paid On Delivery"
            : isCaptured
            ? "Payment Approved"
            : "Paid Online"}
        </span>
      </div>

      <div className="space-y-1.5 pt-2 border-t border-emerald-200/60">
        <div className="flex items-center justify-between">
          <span className="text-slate-600 font-medium">Paid Online:</span>
          <span className="font-mono text-sm font-bold text-emerald-700">
            {convertToLocale({ amount: advancePaid, currency_code: order.currency_code })}
          </span>
        </div>
        {codBalanceDue > 0 && (
          <div className="flex items-center justify-between">
            <span className="text-amber-900 font-semibold">Balance Due on Delivery (COD):</span>
            <span className="font-mono text-sm font-bold text-amber-800">
              {convertToLocale({ amount: codBalanceDue, currency_code: order.currency_code })}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-emerald-800 font-medium pt-1">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span>Encrypted 256-Bit SSL Payment Processing</span>
      </div>
    </div>
  )
}

export default PaymentDetails
