"use client"

import { Shield, Truck, CreditCard, Award, Clock, Globe } from "lucide-react"
import { useParams } from "next/navigation"
import { getRegionCopy } from "@lib/constants/region-copy"
import { usePromotion } from "@lib/context/promotion-context"

interface TrustBadge {
  icon: React.ReactNode
  title: string
  description: string
}

const trustBadges: TrustBadge[] = [
  {
    icon: <Award className="w-6 h-6" />,
    title: "100% Freshness Guaranteed",
    description: "Made fresh daily with traditional recipes"
  },
  {
    icon: <Shield className="w-6 h-6" />,
    title: "Hygienically Packed",
    description: "Sealed in food-grade containers for safety"
  },
  {
    icon: <CreditCard className="w-6 h-6" />,
    title: "Secure Payments",
    description: "Safe & encrypted payment processing"
  },
  {
    icon: <Truck className="w-6 h-6" />,
    title: "Same Day Dispatch",
    description: "Orders before 2 PM shipped same day"
  },
  {
    icon: <Clock className="w-6 h-6" />,
    title: "Quick Delivery",
    description: "1-4 days delivery across India"
  },
  {
    icon: <Shield className="w-6 h-6" />,
    title: "Transit Insured*",
    description: "Every box protected against transit loss or damage"
  }
]

interface TrustBadgesProps {
  variant?: 'default' | 'compact' | 'minimal'
  showAll?: boolean
  className?: string
}

export default function TrustBadges({ 
  variant = 'default', 
  showAll = false,
  className = "" 
}: TrustBadgesProps) {
  const params = useParams()
  const copy = getRegionCopy(String(params?.countryCode || "in"))
  const localizedBadges: TrustBadge[] = trustBadges.map((b) =>
    b.title === "Quick Delivery"
      ? { ...b, title: copy.isIntl ? "Global Air Express" : "Quick Pan-India Delivery", description: copy.deliverySlaLong }
      : b.title === "Same Day Dispatch"
      ? { ...b, description: copy.dispatchPromise }
      : b
  )
  const displayBadges = showAll ? localizedBadges : localizedBadges.slice(0, 3)

  if (variant === 'minimal') {
    return (
      <div className={`flex flex-wrap gap-4 justify-center ${className}`}>
        {displayBadges.map((badge, index) => (
          <div 
            key={index}
            className="flex items-center gap-2 text-sm text-luxury-charcoal/80"
          >
            <div className="text-luxury-gold">
              {badge.icon}
            </div>
            <span className="font-medium">{badge.title}</span>
          </div>
        ))}
      </div>
    )
  }

  if (variant === 'compact') {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 ${className}`}>
        {displayBadges.map((badge, index) => (
          <div 
            key={index}
            className="flex items-center gap-3 p-3 bg-luxury-cream/50 rounded-base border border-luxury-gold/10 hover:border-luxury-gold/20 transition-colors"
          >
            <div className="flex-shrink-0 w-10 h-10 bg-luxury-gold/10 rounded-base flex items-center justify-center text-luxury-gold">
              {badge.icon}
            </div>
            <div>
              <h4 className="font-medium text-luxury-charcoal text-sm">{badge.title}</h4>
              <p className="text-xs text-luxury-charcoal/60">{badge.description}</p>
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 ${className}`}>
      {displayBadges.map((badge, index) => (
        <div 
          key={index}
          className="group bg-white rounded-xl p-6 border border-luxury-gold/10 hover:border-luxury-gold/20 hover:shadow-lg hover:shadow-luxury-gold/5 transition-all duration-300"
        >
          <div className="flex items-center gap-4">
            <div className="flex-shrink-0 w-12 h-12 bg-gradient-to-br from-luxury-gold/10 to-luxury-gold/5 rounded-xl flex items-center justify-center text-luxury-gold group-hover:scale-110 transition-transform duration-200">
              {badge.icon}
            </div>
            <div>
              <h4 className="font-semibold text-luxury-charcoal mb-1">{badge.title}</h4>
              <p className="text-sm text-luxury-charcoal/70">{badge.description}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

// Compact horizontal version for product pages
export function ProductTrustBadges({
  className = "",
  countryCode,
}: {
  className?: string
  countryCode?: string
}) {
  const params = useParams()
  const copy = getRegionCopy(countryCode || String(params?.countryCode || "in"))
  const { threshold, intlThreshold } = usePromotion()

  const compactBadges = copy.isIntl
    ? [
        {
          icon: <Globe className="w-4 h-4" />,
          title: "5–8d Air Express",
          sub: "Tracked DHL / FedEx",
        },
        {
          icon: <Shield className="w-4 h-4" />,
          title: "Export Vacuum Seal",
          sub: "30+ day shelf life",
        },
        {
          icon: <CreditCard className="w-4 h-4" />,
          title: "USD Cards & PayPal",
          sub: `Free shipping US$${intlThreshold}+`,
        },
        {
          icon: <Award className="w-4 h-4" />,
          title: "100% Veg · Dairy-Free",
          sub: "Customs-ready packs",
        },
      ]
    : [
        {
          icon: <Truck className="w-4 h-4" />,
          title: "24h Agra Dispatch",
          sub: "Packed fresh daily",
        },
        {
          icon: <Shield className="w-4 h-4" />,
          title: "30-Day Vacuum Seal",
          sub: "Zero preservatives",
        },
        {
          icon: <CreditCard className="w-4 h-4" />,
          title: "UPI · Cards · 50% COD",
          sub: `Free delivery ₹${threshold}+`,
        },
        {
          icon: <Award className="w-4 h-4" />,
          title: "FSSAI Certified",
          sub: "Reg. 22725113001738",
        },
      ]

  return (
    <div className={`grid grid-cols-2 gap-2.5 p-3 rounded-2xl bg-[#FFFDF9] border border-amber-200/70 font-jakarta ${className}`}>
      {compactBadges.map((badge) => (
        <div key={badge.title} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-amber-100/80 shadow-2xs">
          <div className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200/60 flex items-center justify-center text-petha-amber flex-shrink-0 mt-0.5">
            {badge.icon}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-slate-900 leading-snug">
              {badge.title}
            </div>
            <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
              {badge.sub}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
} 