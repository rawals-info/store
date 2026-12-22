import Link from "next/link"
import Breadcrumb from "@modules/common/components/breadcrumb"
import { Truck, ShieldCheck, Clock, MapPin, Sparkles, AlertCircle, Video } from "lucide-react"
import { Metadata } from "next"
import { isIntlCountry } from "@lib/constants/region-copy"
import { getStorefrontThresholds } from "@lib/data/storefront-settings"

export const dynamic = 'force-static'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ countryCode: string }>
}): Promise<Metadata> {
  const { countryCode } = await params
  const isIntl = isIntlCountry(countryCode)
  return {
    title: isIntl
      ? "Worldwide Air Express Shipping Policy | Taj Petha Agra"
      : "Shipping & Nationwide Delivery Policy | Taj Petha Agra",
    description: isIntl
      ? "Learn about Taj Petha's export-grade vacuum packaging, DHL/FedEx 5–8 day international air express, weight-slab rates, and DDU customs policy."
      : "Learn about Taj Petha's temperature-sealed air express packaging, transit insurance, 5-minute email-only cancellation cutoff, and nationwide delivery timelines.",
  }
}

export default async function ShippingPage({
  params,
}: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await params
  const isIntl = isIntlCountry(countryCode)
  const { intlFreeThreshold } = await getStorefrontThresholds()
  return (
    <div className="bg-[#FAF8F5] min-h-screen py-6 sm:py-10 font-jakarta">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        
        {/* Header */}
        <div className="bg-white rounded-3xl border border-amber-100/90 p-5 sm:p-7 shadow-xs text-center">
          <Breadcrumb
            items={[{ label: "Shipping & Delivery Policy", isCurrent: true }]}
            countryCode={countryCode}
            className="p-0 bg-transparent border-0 mb-3 justify-center"
          />

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100/80 border border-amber-200 text-amber-950 text-[11px] font-bold uppercase tracking-wider mb-3">
            <Truck className="w-3.5 h-3.5 text-petha-amber" />
            <span>
              {isIntl
                ? "Global Air Express Logistics (DHL / FedEx / Aramex)"
                : "Pan-India Transit Insured Air Logistics"}
            </span>
          </div>

          <h1 className="font-cormorant text-2xl sm:text-4xl font-bold text-slate-900 leading-tight">
            {isIntl ? "Worldwide Air Express Shipping Policy" : "Shipping & Fresh Delivery Policy"}
          </h1>

          <p className="text-xs sm:text-sm text-slate-600 mt-2 max-w-xl mx-auto">
            {isIntl
              ? "Packed fresh daily in Agra in export-grade vacuum-sealed boxes and flown to 50+ countries via tracked Air Express."
              : "Packed fresh daily in Agra and delivered to your doorstep in sealed, food-grade packaging with complete carrier transit insurance."}
          </p>
        </div>

        {/* Content Card */}
        <div className="bg-white rounded-3xl border border-amber-100/90 p-5 sm:p-8 shadow-xs space-y-7 text-sm sm:text-base text-slate-700 leading-relaxed">
          
          {/* Quick Perks */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-8 border-b border-slate-100">
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/70 space-y-1">
              <span className="font-bold text-xs uppercase tracking-wider text-amber-900 block">Dispatch Time</span>
              <p className="font-bold text-base text-slate-900">{isIntl ? "24h Export Dispatch" : "Same-Day Dispatch"}</p>
              <p className="text-xs text-slate-500">{isIntl ? "Vacuum-sealed fresh daily" : "For orders before 2:00 PM IST"}</p>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/70 space-y-1">
              <span className="font-bold text-xs uppercase tracking-wider text-amber-900 block">Estimated Delivery</span>
              <p className="font-bold text-base text-slate-900">{isIntl ? "5–8 Business Days" : "3–6 Business Days"}</p>
              <p className="text-xs text-slate-500">{isIntl ? "Live quote by weight & postal code" : "Check pincode on product page for live ETA"}</p>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/70 space-y-1">
              <span className="font-bold text-xs uppercase tracking-wider text-amber-900 block">{isIntl ? "Free Shipping" : "Transit Insurance"}</span>
              <p className="font-bold text-base text-slate-900">{isIntl ? `Orders US$${intlFreeThreshold}+` : "100% Insured"}</p>
              <p className="text-xs text-slate-500">{isIntl ? `Weight-based Air Express below US$${intlFreeThreshold}` : "Covered by logistics carriers"}</p>
            </div>
          </div>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              1. 5-Minute Email-Only Cancellation Cutoff Before Production
            </h2>
            <p>
              Because our sweets are made fresh daily without artificial preservatives, paid orders enter kitchen preparation and vacuum-seal packaging immediately. Customers may request a full-refund cancellation <strong>only within 5 minutes of payment confirmation</strong> exclusively by emailing <a href="mailto:support@tajpetha.in" className="text-petha-amber font-bold hover:underline">support@tajpetha.in</a> with the Order ID. <strong>WhatsApp messages, phone calls, or DMs are not eligible for cancellations.</strong> After 5 minutes, any cancellation request requires a formal Production &amp; Dispatch Review and is not guaranteed; if approved before courier handover, only a <strong>partial refund</strong> (after deducting batch preparation, packaging, and gateway charges) may be issued. Once dispatched or manifested, orders cannot be cancelled.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              2. Packaging &amp; Sealed Freshness
            </h2>
            <p>
              Because Agra Petha is a delicate, juicy confection, we take special precautions to preserve its melt-in-mouth texture. Every batch is vacuum-sealed in multi-layer food-grade pouches immediately after cooling. These pouches are enclosed in reinforced protective boxes to prevent any damage or leakage during transit.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              3. Estimated Delivery Timelines by Region
            </h2>
            {isIntl ? (
              <ul className="list-disc pl-5 space-y-2 text-slate-700">
                <li><strong>Standard &amp; Express Air Tiers:</strong> Choose between Standard International Air (8–15 business days) or Express International Air (5–7 business days) at checkout once you enter your ZIP / Postal Code.</li>
                <li><strong>Customs, Duties &amp; Importer of Record (DDU):</strong> International shipments are sent <strong>Delivered Duty Unpaid (DDU)</strong>. The buyer/recipient is the Importer of Record and is solely responsible for paying all destination import duties, VAT/GST, customs brokerage fees, and providing any KYC/ID requested by customs or the courier.</li>
                <li><strong>Destination Food Rules &amp; Customs Holds:</strong> The buyer is responsible for ensuring ordered sweets are permitted for personal import in their country. If customs holds, quarantines, destroys, or returns a parcel due to unpaid duties, missing KYC, or local import restrictions, no refund or free reshipment applies.</li>
                <li><strong>Live Shipping API &amp; Carrier Surcharge Adjustments:</strong> Checkout shipping quotes are fetched from third-party courier APIs. If a carrier applies a remote-area surcharge, fuel surcharge, address-correction fee, or volumetric weight adjustment after booking, Taj Petha reserves the right to request the additional shipping difference prior to dispatch (any pre-dispatch cancellation request is reviewed on a case-by-case basis).</li>
              </ul>
            ) : (
              <ul className="list-disc pl-5 space-y-2 text-slate-700">
                <li><strong>Delhi NCR, Uttar Pradesh &amp; North India:</strong> 2–4 business days.</li>
                <li><strong>Major Metros (Mumbai, Bengaluru, Hyderabad, Chennai, Kolkata, Pune):</strong> 3–5 business days.</li>
                <li><strong>Rest of India (Tier 2/3 Cities &amp; States):</strong> 4–6 business days.</li>
                <li><strong>Remote &amp; North-East Locations:</strong> 5–7 business days.</li>
              </ul>
            )}
            <p className="text-xs text-slate-500 pt-1">
              *Please note that delivery timelines are courier transit estimates. Delays caused by weather, festive rush (Diwali, Rakhi), or airline cargo congestion are beyond our direct control and do not constitute grounds for instant cancellation of dispatched shipments.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              4. Third-Party Courier Transit Insurance &amp; Damage Claims
            </h2>
            <p>
              All shipments from Taj Petha are insured against transit loss or physical damage through our logistics partners (
              {isIntl ? "ShiprocketX, Aramex, DHL, FedEx" : "BlueDart, Delhivery, DTDC"}). If an outer carton arrives damaged or tampered:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-700">
              <li>Customers must record a continuous <strong>Pure Unboxing Video</strong> (unedited, single-shot, showing sealed outer box before cutting).</li>
              <li>Notify our desk within <strong>24 hours of delivery</strong> with the video and photos.</li>
              <li>Taj Petha lodges an insurance claim with the courier partner; resolutions are issued upon verification of the courier&apos;s survey report.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              5. Delivery Address Accuracy &amp; Failed Deliveries (RTO)
            </h2>
            <p>
              Customers must ensure the full address with landmarks, {isIntl ? "ZIP / Postal Code" : "PIN code"}, and active {isIntl ? "phone number" : "mobile number"} are provided. If a shipment is returned to origin (RTO) or abandoned due to an incorrect address, non-availability of the recipient, {isIntl ? "unpaid customs duties, " : ""}or refusal to accept at the doorstep, no refunds or free re-shipments will be provided because perishable sweets spoil during return transit.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              6. Order Tracking &amp; Logistics Partners
            </h2>
            <p>
              {isIntl ? (
                <>All international orders are dispatched via <strong>DHL, FedEx, Aramex, or Delhivery Cross-Border Air Express</strong>. Once your parcel leaves our Agra facility, you will receive an automated email with your live Air Waybill (AWB) tracking link. International orders require 100% online payment (Cards / PayPal / Razorpay International). For assistance, email <a href="mailto:support@tajpetha.in" className="text-petha-amber font-bold hover:underline">support@tajpetha.in</a>.</>
              ) : (
                <>All pan-India orders are dispatched via <strong>Delhivery Express Air &amp; Surface Logistics</strong>. As soon as your package is manifested at our Agra facility, you will receive an automated email notification with your live Delhivery Waybill (AWB) tracking number. For Partial COD and Full COD orders, the balance due can be paid via cash or UPI QR to the Delhivery delivery partner at your doorstep. For express assistance, contact our helpline at <a href="https://wa.me/919259418994" className="text-petha-amber font-bold hover:underline">+91 92594 18994</a> or email <a href="mailto:support@tajpetha.in" className="text-petha-amber font-bold hover:underline">support@tajpetha.in</a>.</>
              )}
            </p>
          </section>

        </div>
      </div>
    </div>
  )
}