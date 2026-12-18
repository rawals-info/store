import Link from "next/link"
import Breadcrumb from "@modules/common/components/breadcrumb"
import { ShieldCheck, Truck, Package, Clock, AlertCircle, Phone, AlertTriangle, Scale, Lock, HeartPulse } from "lucide-react"
import { Metadata } from "next"
import { isIntlCountry } from "@lib/constants/region-copy"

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
      ? "International Terms & Conditions | Taj Petha Agra"
      : "Terms & Conditions | Taj Petha Agra",
    description: isIntl
      ? "Official International Terms of Service, USD pricing, DDU customs duties, perishable export policy, allergen disclaimer, and order conditions of Taj Petha."
      : "Read the official Terms of Service, perishable goods policy, allergen disclaimer, health liability waiver, transit insurance, and order conditions of Taj Petha.",
  }
}

export default async function TermsPage({
  params,
}: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await params
  const isIntl = isIntlCountry(countryCode)
  return (
    <div className="bg-[#FAF8F5] min-h-screen py-6 sm:py-10 font-jakarta">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        
        <div className="bg-white rounded-3xl border border-amber-100/90 p-5 sm:p-7 shadow-xs text-center">
          <Breadcrumb
            items={[{ label: "Terms of Service", isCurrent: true }]}
            countryCode={countryCode}
            className="p-0 bg-transparent border-0 mb-3 justify-center"
          />

          <h1 className="font-cormorant text-2xl sm:text-4xl font-bold text-slate-900 leading-tight">
            Terms of Service &amp; Conditions
          </h1>
          <p className="text-xs text-slate-500 mt-1.5">Last updated: December 2026</p>
        </div>

        <div className="bg-white rounded-3xl border border-amber-100/90 p-5 sm:p-8 shadow-xs space-y-8 text-sm sm:text-base text-slate-700 leading-relaxed">
          
          {/* Section 1 */}
          <section className="space-y-2">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              1. Overview &amp; Acceptance of Terms
            </h2>
            <p>
              This website is owned and operated by Taj Petha Confectioners, Agra, Uttar Pradesh, India (FSSAI Registration Number: <strong>22725113001738</strong>). Throughout this document, the terms &quot;we&quot;, &quot;us&quot;, &quot;our&quot;, and &quot;Taj Petha&quot; refer to Taj Petha Confectioners. By visiting our site, accessing content, or placing an order, you agree to be bound by these Terms of Service, our Privacy Policy, and our Cancellation, Returns &amp; Transit Claims Policy. If you do not agree to all terms, you must not access or use our platform.
            </p>
          </section>

          {/* Section 2 */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              2. Artisanal Confectionery &amp; Natural Variations
            </h2>
            <p>
              All products (Petha, Dalmoth, Peanuts, Namkeen, Ghazak) are handcrafted in Agra in small daily batches using natural winter melon (ash gourd), sugar syrup, dry fruits, and aromatic spices. Because our products are prepared without chemical bleaching or artificial stabilizers, slight variations in natural translucency, fruit syrup saturation, slice thickness, and shape are authentic hallmarks of artisanal halwai craftsmanship and do not constitute defective merchandise.
            </p>
          </section>

          {/* Section 3 */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              3. Pricing, Taxes &amp; Secure Payment Processing
            </h2>
            <p>
              {isIntl ? (
                <>
                  All international product prices are stated in United States Dollars (US$). Export orders are zero-rated for Indian GST; any destination import duties, local VAT/GST, or customs clearance fees are the buyer&apos;s responsibility under Delivered Duty Unpaid (DDU) terms. Payments are securely processed through PCI-DSS Level 1 compliant payment gateways (International Cards, PayPal, and Razorpay). Taj Petha does not store card numbers or banking credentials. Promotional coupon codes (such as <code className="bg-amber-100/70 text-amber-900 px-1.5 py-0.5 rounded text-xs font-mono">SWEET20</code>) are promotional concessions that may be modified or withdrawn at any time.
                </>
              ) : (
                <>
                  All product prices are stated in Indian Rupees (INR) and are inclusive of applicable Goods and Services Tax (GST). Payments are securely processed through RBI-authorized payment aggregators (e.g. Razorpay) supporting UPI, Credit/Debit Cards, and NetBanking under PCI-DSS Level 1 compliance. Taj Petha does not store banking credentials, card numbers, or UPI PINs. Promotional coupon codes (such as <code className="bg-amber-100/70 text-amber-900 px-1.5 py-0.5 rounded text-xs font-mono">SWEET20</code>) are promotional concessions that may be modified or withdrawn at any time.
                </>
              )}
            </p>
          </section>

          {/* Section 4 */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              4. Perishable Food Products &amp; Zero Return Policy
            </h2>
            <p>
              In accordance with the <strong>Food Safety and Standards Authority of India (FSSAI)</strong> mandates and the <strong>Consumer Protection (E-Commerce) Rules, 2020</strong>, all confections and savouries are classified as perishable goods. <strong>We strictly do not accept physical returns, exchanges, or taste-based refund requests once an order has been delivered and received.</strong> Orders cannot be returned or refunded based on personal taste, sweetness preference, or change of mind.
            </p>
          </section>

          {/* Section 5: Allergen & Cross-Contamination */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <AlertTriangle className="w-5 h-5 text-amber-700 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                5. Allergen Warning, Facility Cross-Contamination &amp; Customer Responsibility
              </h2>
            </div>
            <p>
              Our confections and namkeens are prepared in kitchens where <strong>tree nuts (cashews, almonds, pistachios), peanuts, dairy/milk solids (khoya, mawa, ghee), melon seeds (magaz), sesame seeds, and trace wheat/gluten</strong> are handled. While we maintain rigorous hygiene practices, we cannot guarantee that any item is 100% free of trace allergens.
            </p>
            <p>
              It is the sole responsibility of the customer and final consumer to carefully review ingredient descriptions prior to purchase and consumption. <strong>Taj Petha strictly disclaims all liability for any allergic reactions, hypersensitivity, medical emergencies, or anaphylaxis resulting from consumption.</strong>
            </p>
          </section>

          {/* Section 6: Health Conditions & Dietary Restrictions */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <HeartPulse className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                6. Pre-Existing Health Conditions &amp; Voluntary Consumption
              </h2>
            </div>
            <p>
              Taj Petha sweets are traditional Indian confections rich in natural sugars, glucose, ghee, and dense nutrition. Customers with <strong>diabetes, hypertension, cardiac conditions, lactose intolerance, nut allergies, pregnancy-related dietary restrictions, or other medical conditions</strong> must consult their treating physician before consuming our products. Consumption is strictly voluntary and undertaken at the consumer&apos;s own risk. Taj Petha shall not be held liable for any adverse health complications arising from consumption.
            </p>
          </section>

          {/* Section 7: Storage & Spoilage */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Package className="w-5 h-5 text-emerald-700 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                7. Storage Guidelines &amp; Post-Delivery Spoilage Disclaimer
              </h2>
            </div>
            <p>
              Because our sweets contain zero synthetic chemical preservatives, proper post-delivery storage is critical. Unopened vacuum-sealed packs must be stored in a cool, dry place away from heat and sunlight. Once opened, sweets must immediately be transferred to an airtight container, refrigerated, and consumed within 7–10 days. <strong>Taj Petha accepts zero liability for fermentation, mold development, or gastrointestinal illness resulting from improper home storage, failure to refrigerate, or consumption past the recommended period.</strong>
            </p>
          </section>

          {/* Section 8: 5-Minute Email-Only Cancellation & Post-Payment Review */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Clock className="w-5 h-5 text-amber-700 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                8. Order Cancellation Policy (Strict 5-Minute Email-Only Window)
              </h2>
            </div>
            <p>
              Once an order is paid, it is routed directly into fresh-batch halwai production, vacuum-seal packaging, and courier manifest allocation. Customers may request a full-refund cancellation <strong>only within 5 minutes of payment confirmation</strong>, exclusively by sending an email to <a href="mailto:support@tajpetha.in" className="text-petha-amber font-bold hover:underline">support@tajpetha.in</a> with your Order ID. <strong>Communication via WhatsApp, phone calls, SMS, or social media messages is strictly not eligible or valid for order cancellation or refund requests.</strong>
            </p>
            <p>
              <strong>After 5 Minutes of Payment (Production Review &amp; Partial Refund Only):</strong> Any cancellation request emailed after the 5-minute cutoff cannot be guaranteed and is subject to a formal <strong>Production &amp; Dispatch Review</strong>. If the order has already entered packing, sealing, or courier handover, it is strictly non-cancellable and non-refundable as a perishable food item. Where a pre-dispatch cancellation is approved as a goodwill exception upon review, Taj Petha reserves the right to issue <strong>only a partial refund</strong> (deducting fresh-batch preparation, custom packaging, and payment-gateway processing costs) rather than a full refund.
            </p>
          </section>

          {/* Section 9: Courier Transit Insurance & Pure Unboxing Video */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Truck className="w-5 h-5 text-petha-amber flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                9. Third-Party Courier Transit Insurance &amp; Pure Unboxing Video Protocol
              </h2>
            </div>
            <p>
              Every consignment dispatched from our Agra facility is transit-insured through our logistics partners ({isIntl ? "ShiprocketX, Aramex, DHL, FedEx" : "BlueDart, Delhivery, DTDC"}). In the event of physical parcel damage, tampering, or transit loss:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-700">
              <li><strong>24-Hour Notice Window:</strong> Claims must be formally submitted within <strong>24 hours of delivery</strong> as tracked on the courier portal.</li>
              <li><strong>Mandatory Pure Unboxing Video:</strong> The customer must provide an uninterrupted, unedited, single-shot video recorded <em>before</em> any courier tape is cut, showing a 360-degree view of the sealed box, the AWB shipping label clearly in focus, and real-time unboxing. Edited, paused, or post-opening videos will result in immediate claim rejection.</li>
              <li><strong>Courier Investigation:</strong> Taj Petha lodges an insurance claim with the courier partner. Corrective action (replacement dispatch or insurance claim credit) is strictly subject to the courier&apos;s verified survey findings. Taj Petha does not issue unconditional instant payouts prior to carrier investigation.</li>
            </ul>
          </section>

          {/* Section 10: Address Accuracy & RTO */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              10. Customer Delivery Information &amp; Return to Origin (RTO)
            </h2>
            <p>
              The customer is solely responsible for providing an accurate shipping address with landmarks, {isIntl ? "ZIP / Postal Code" : "PIN code"}, and active telephone number. If a parcel is returned to origin (RTO) or abandoned due to an incorrect address, recipient unavailability, {isIntl ? "unpaid customs duties, " : ""}or refusal to accept delivery at the doorstep, no refund or free reshipment will be granted, as returned perishable confections cannot be restocked and spoil in transit.
            </p>
          </section>

          {/* Section 11: Limitation of Liability */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Scale className="w-5 h-5 text-slate-800 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                11. Limitation of Liability
              </h2>
            </div>
            <p>
              To the maximum extent permitted by applicable Indian law, the total cumulative liability of Taj Petha for any claim, dispute, delivery delay, or damage arising out of any purchase shall be <strong>strictly limited to the actual purchase price paid by the customer for that specific order</strong>. Under no circumstances shall Taj Petha be liable for indirect, incidental, punitive, or consequential damages, including loss of festive celebration, gifting inconvenience, or emotional distress.
            </p>
          </section>

          {/* Section 12: Force Majeure */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              12. Force Majeure &amp; Festive Logistics Delays
            </h2>
            <p>
              Estimated delivery timelines (e.g. 24–48 hours) are courier transit approximations and do not constitute contractually guaranteed arrival dates. Taj Petha is not liable for carrier delays caused by airline cargo congestion, adverse weather, highway blockades, national holidays, strikes, or peak festive rush (such as Rakhi, Diwali, or Holi). Courier transit delays do not entitle the customer to cancel dispatched consignments or demand instant refunds.
            </p>
          </section>

          {/* Section 13: Anti-Defamation & Chargeback Fraud */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Lock className="w-5 h-5 text-rose-700 flex-shrink-0" />
              <h2 className="font-cormorant text-2xl sm:text-3xl font-bold">
                13. Anti-Blackmail &amp; Fraudulent Chargeback Policy
              </h2>
            </div>
            <p>
              Filing unjustified bank or card chargebacks after receiving an approved partial refund under Section 8, without providing mandatory unboxing documentation, or using informal WhatsApp threats/defamatory reviews to coerce instant full cash refunds for perishable goods constitutes a material breach of these Terms. All partial refunds issued after the 5-minute production cutoff are final settlement, and Taj Petha reserves the right to contest chargebacks using checkout policy consent logs, order/email timestamps, and kitchen preparation records, as well as blacklist offending accounts and pursue remedies under Indian civil and cyber laws.
            </p>
          </section>

          {/* Section 14: Indemnification */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              14. Indemnification &amp; Gifting Liability
            </h2>
            <p>
              The customer assumes full personal responsibility for how purchased sweets are stored, handled, and distributed to third parties, including family members, children, guests, or gift recipients. The customer agrees to indemnify, defend, and hold harmless Taj Petha Confectioners, its owners, and staff from any third-party claims, notices, medical costs, or damages arising from post-delivery food handling, allergen exposure, or consumption.
            </p>
          </section>

          {/* Section 15: Governing Law & Jurisdiction */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              15. Governing Law &amp; Exclusive Territorial Jurisdiction
            </h2>
            <p>
              These Terms of Service and all transactions conducted on this website shall be governed by and construed in accordance with the laws of the Republic of India. Any dispute, controversy, or claim arising out of or relating to your purchase shall be subject to the <strong>exclusive territorial jurisdiction of the competent courts in Agra, Uttar Pradesh, India</strong>.
            </p>
          </section>

          {/* Section 16: Payment Options, COD & Transit Guarantee */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              16. Prepaid Discounts, Partial/Full COD &amp; Transit Damage Guarantee
            </h2>
            <p>
              <strong>100% Online Prepaid Orders:</strong> Eligible for an extra 5% instant discount and priority air dispatch.
            </p>
            <p>
              <strong>50% Advance + 50% Cash on Delivery (Partial COD):</strong> Customers pay 50% of the order total online at checkout and the remaining 50% in cash or UPI to the Delhivery delivery executive upon arrival. Due to the perishable nature of fresh Agra sweets, the 50% advance deposit is non-refundable if the customer refuses a verified delivery attempt or provides an unreachable phone/address.
            </p>
            <p>
              <strong>100% Cash on Delivery (Full COD):</strong> Subject to a non-refundable ₹99 COD handling &amp; verification fee.
            </p>
            <p>
              <strong>Transit Damage &amp; Protection Guarantee (2% Optional Add-On)*:</strong> This optional add-on is a seller-assisted transit protection plan (and is not an IRDAI-regulated insurance policy). Compensation or replacement is <strong>strictly contingent upon formal investigation, approval, and reimbursement settlement from our logistics carrier (Delhivery) / transit insurer</strong>, which may take <strong>30 to 90+ days (several months)</strong> depending on carrier claim resolution. Claims require an uncut, continuous 360-degree unboxing video showing the intact AWB shipping label submitted within 24 hours of delivery. Maximum liability is strictly capped at the net invoice value of the damaged items (excluding shipping, protection, and COD fees), and excludes spoilage caused by recipient unavailability, address errors, or refusal of delivery.
            </p>
          </section>

          {/* Section 17: International Orders, Customs & Export Perishables */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              17. International Orders, Customs Duties (DDU) &amp; Export Restrictions
            </h2>
            <p>
              <strong>Eligible Products &amp; 100% Prepaid Only:</strong> Only select vacuum-sealed, export-safe varieties are eligible for international dispatch. Fresh, high-moisture perishables (such as Paan Petha) are restricted to domestic India delivery. All international orders require 100% online prepayment; Cash on Delivery is unavailable outside India.
            </p>
            <p>
              <strong>Customs Duties, Import Taxes &amp; Clearance (DDU):</strong> International shipments are dispatched on a <strong>Delivered Duty Unpaid (DDU)</strong> basis. The buyer acts as the <strong>Importer of Record</strong> and is solely responsible for paying any import duties, VAT/GST, customs inspection/brokerage fees, and providing any KYC/ID requested by destination customs or the carrier, as well as verifying that ordered items are permitted for personal import.
            </p>
            <p>
              <strong>Shipping API Discrepancies &amp; Carrier Surcharges:</strong> Checkout shipping quotes are generated via third-party courier APIs. If an automated quote under-calculates volumetric weight, remote-area surcharges, or address-correction fees billed by the carrier, Taj Petha reserves the right to request the additional shipping payment prior to dispatch (any pre-dispatch cancellation request is reviewed on a case-by-case basis).
            </p>
            <p>
              <strong>Customs Refusal, Delays &amp; Cancellations:</strong> If a recipient refuses to pay customs duties, fails to respond to carrier clearance requests, or if customs quarantines/destroys/returns the parcel, <strong>no refund will be issued</strong>. Customs holds, agricultural/FDA inspections, and airline delays do not qualify for cancellation or chargebacks. All international orders are governed by the strict <strong>5-minute email-only cancellation rule</strong> (Section 8).
            </p>
          </section>

          {/* Section 18: Contact */}
          <section className="space-y-3">
            <h2 className="font-cormorant text-2xl sm:text-3xl font-bold text-slate-900">
              18. Customer Support &amp; Grievances
            </h2>
            <p>
              For inquiries or assistance regarding these Terms, please contact our customer desk at{" "}
              <a href="mailto:support@tajpetha.in" className="text-petha-amber font-bold hover:underline">
                support@tajpetha.in
              </a>{" "}
              or via WhatsApp at{" "}
              <a href="https://wa.me/919259418994" className="text-petha-amber font-bold hover:underline">
                +91 92594 18994
              </a>
              .
            </p>
          </section>

        </div>

      </div>
    </div>
  )
}