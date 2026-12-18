# Taj Petha — International Expansion Context & Handoff

**Workspace:** `/home/sid/client_website_done/petha/store`  
**Current `HEAD` (Production):** `88164d7077` (`fix(checkout): fix DiscountPopup hooks crash, redirect empty checkout to cart, auto-reload stale chunks`)  
**Important:** All International Expansion work below is **uncommitted in the local working tree** — do NOT push to git until testing is complete and the user asks.

---

## 1. Exact `git status` Summary

### Modified Files (`M`)
- **Backend:**
  - `backend/src/admin/routes/delhivery/page.tsx` — Added International Shipping & Markup settings panel (`intl_enabled`, `intl_shipping_markup_percent`, `intl_tare_weight_grams`, `intl_free_shipping_threshold_usd`, `intl_usd_inr_rate`).
  - `backend/src/admin/widgets/delhivery-order-widget.tsx` — Added Gift Order & `"HIDE PRICES ON PACKING SLIP"` banner + Gift Note display.
  - `backend/src/api/store/carts/[id]/checkout-options/route.ts` — Added USD `$1.00` floor for Transit Protection (vs `₹10` INR) and skipped India's `₹59` shipping overwrite on non-INR carts.
  - `backend/src/api/store/track-order/route.ts`
  - `backend/src/subscribers/order-admin-notify.ts` — Added Gift Order alert (`DO NOT INCLUDE PRICE INVOICE INSIDE BOX`) to admin email.
  - `backend/src/subscribers/order-confirmation-email.ts` — Added Gift Order note (`Prices will be hidden on the packing slip`) to customer email.
  - `backend/src/subscribers/order-refunded-email.ts`
  - `backend/src/subscribers/order-shipped-email.ts`
  - `backend/src/util/checkout-settings.ts` — Added international config fields to `CheckoutSettings`.
- **Frontend:**
  - `frontend/public/sitemap.xml`
  - `frontend/src/app/[countryCode]/(main)/buy-petha-online/page.tsx` — Dynamic `priceCurrency` (`USD`/`INR`) in JSON-LD.
  - `frontend/src/app/[countryCode]/(main)/categories/[...category]/page.tsx` — Added `.catch(() => [])` in `generateStaticParams` for offline build resilience.
  - `frontend/src/app/[countryCode]/(main)/categories/page.tsx` — Replaced `getIndiaRegion()` with `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/(main)/city/[citySlug]/page.tsx` — Dynamic `priceCurrency` (`USD`/`INR`) in JSON-LD.
  - `frontend/src/app/[countryCode]/(main)/collections/page.tsx` — Replaced `getIndiaRegion()` with `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/(main)/page.tsx` — `getRegion(countryCode)`, `hreflang` alternates, dynamic JSON-LD `priceCurrency`, `"What Is Agra Petha?"` dietary strip abroad, diaspora cities section abroad.
  - `frontend/src/app/[countryCode]/(main)/products/page.tsx` — Replaced `getIndiaRegion()` with `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/(main)/search/page.tsx` — Replaced `getIndiaRegion()` with `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/(main)/store/page.tsx` — Replaced `getIndiaRegion()` with `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/(main)/terms/page.tsx` — Added Section 17 International DDU/Customs T&Cs.
  - `frontend/src/app/[countryCode]/(main)/track-order/page.tsx` — Dynamic `getRegion(countryCode)`.
  - `frontend/src/app/[countryCode]/layout.tsx` — Mounted `<RegionSuggestionToast />` alongside `<DiscountPopup />`.
  - `frontend/src/app/api/products/popular/route.ts` — `force-dynamic`, filters out `international_eligible !== true` when `countryCode !== "in"`, formats via `formatCurrencyAmount`.
  - `frontend/src/components/AddedToCartModal.tsx` — Dynamic USD `$` / `$99` threshold & Air Express notice abroad.
  - `frontend/src/components/QuickBuyModal.tsx` — Dynamic USD `$` formatting via `formatCurrencyAmount`.
  - `frontend/src/lib/constants/api-fields.ts` — Added `metadata` to `LIST`, `SEARCH`, `RELATED` and `*variants.calculated_price` to `DETAIL`.
  - `frontend/src/lib/data/cart.ts`, `products.ts`, `regions.ts`, `search.ts`, `frontend/src/lib/util/get-valid-countries.ts` — Dynamic region resolution (`INDIA_REGION` 0ms fast-path for `in`).
  - `frontend/src/lib/data/fulfillment.ts` — Switched `/store/shipping-options` to `cache: "no-store"` and fixed `fulfillment_set` typo.
  - `frontend/src/lib/seo/cities.ts` — Added 9 diaspora cities (`New Jersey`, `New York`, `Bay Area`, `Toronto`, `London`, `Dubai`, `Sydney`, `Singapore`, `Frankfurt`).
  - `frontend/src/lib/util/money.ts` — Added `formatCurrencyAmount(amount, currencyCode)` and forced 2 decimals (`$11.00`, `$0.00`) for non-INR currencies in `convertToLocale`.
  - `frontend/src/middleware.ts` — Removed `Accept-Language` (`en-US`) guessing; sets `taj_geo` cookie from real Geo-IP headers; defaults to `/in`.
  - `frontend/src/modules/cart/components/empty-cart-message/index.tsx` — Dynamic `countryCode`, `$99` threshold, USD formatting.
  - `frontend/src/modules/cart/templates/cart-client-wrapper.tsx` — Dynamic `countryCode` upsells, `$99` threshold, India-only item removal banner when switching countries with items in cart.
  - `frontend/src/modules/cart/templates/summary.tsx` — `$99` threshold, USD formatting, hid COD-vs-Online 5% nudge on international carts.
  - `frontend/src/modules/categories/templates/category-template.tsx` — `getRegion(countryCode)`.
  - `frontend/src/modules/checkout/components/discount-code/index.tsx` — Skip India `₹500` coupon block on international carts.
  - `frontend/src/modules/checkout/components/unified-checkout-form/index.tsx` — Searchable 50-country + `Other` flag dropdowns (`CountryFlagSelect`) for Destination Country & Dial Code, live `/store/shipping/international-quote` + Order Summary sync (triggered once ZIP/City entered), `/store/carts/:id/validate-international`, fresh `/store/shipping-options` lookup after address save, Gift Mode UI, Cards/PayPal/Razorpay icons (no UPI/COD), `isAuthorizedTester` guard on Admin Test Order button.
  - `frontend/src/modules/checkout/templates/checkout-summary/index.tsx` — Fixed `shipping_subtotal` (`dynamicShippingSubtotal + feeShippingAmount`), `$99` threshold, USD formatting.
  - `frontend/src/modules/city/templates/city-directory-client.tsx` & `city-landing-client.tsx` — Filtered out India-only items abroad, `"✈️ 5–8d Air"`, USD formatting.
  - `frontend/src/modules/common/components/address-autocomplete/index.tsx` — Dynamic `countryCode` (unrestricted when `"other"`).
  - `frontend/src/modules/common/components/cart-totals/index.tsx` — Only show `FREE` / shipping amount when a delivery method is attached or `rawShipping > 0`; otherwise show `shippingPlaceholder` (`"Calculated at checkout"` / `"Enter your shipping address"`).
  - `frontend/src/modules/common/components/not-found-view/index.tsx` — Dynamic `countryCode` in `/api/products/popular`.
  - `frontend/src/modules/common/components/price-range/index.tsx` — `$0–$50` (`Under $10`, `$10–$20`, `$20+`) for non-INR currencies.
  - `frontend/src/modules/home/components/bestsellers/index.tsx` — USD formatting, `"India Only"` badge + disabled `+ ADD` abroad (India `/in` unchanged).
  - `frontend/src/modules/layout/components/cart-dropdown/index.tsx` — `$99` threshold & USD formatting.
  - `frontend/src/modules/layout/components/country-switcher/index.tsx` — Uses `CountryFlagSelect` + calls `updateRegion` to re-price cart on country switch.
  - `frontend/src/modules/layout/components/promotional-banner/index.tsx` & `footer/index.tsx` — International announcement bar & Footer CountrySwitcher.
  - `frontend/src/modules/products/components/product-actions/index.tsx`, `mobile-actions.tsx`, `option-select.tsx`, `product-preview/index.tsx`, `product-preview/price.tsx`, `product-price/index.tsx`, `related-products/index.tsx`, `product-info/index.tsx`, `store/templates/paginated-products.tsx` — Dynamic currency, `getRegion(countryCode)`, India-only restriction banner/hide abroad.

### New / Untracked Files (`??`)
- `backend/scripts/seed-international-region.ts` — Adds `"usd"` to Store `supported_currencies`, creates `"Global (USD)"` region (50 countries), `"Global International"` service zone, and `"International Air Express"` shipping option (`$38.99`/`$39`).
- `backend/scripts/apply-intl-pricing.ts` — Applies USD prices & `international_eligible` metadata from `international_pricing.md`.
- `backend/scripts/verify-international.ts` — 18 unit tests for international eligibility, weights, and shipping math.
- `backend/src/admin/widgets/product-international-widget.tsx` — Admin product widget with auto-saving `Eligible for International Air Express` switch + Weight/HSN.
- `backend/src/api/store/carts/[id]/validate-international/` — Validates international eligibility/payment mode, syncs live shipping rate + refreshes `payment_collection`, and saves Gift Mode metadata.
- `backend/src/api/store/shipping/international-quote/` — Calculates ShiprocketX +20% markup quote (whole-dollar USD, `$99+` free threshold, deterministic slab fallback).
- `backend/src/util/international-eligibility.ts` & `international-shipping.ts`
- `frontend/src/modules/common/components/country-flag-select/` — Reusable flag-image dropdown (`flagcdn.com`, searchable, supports `other` Globe).
- `frontend/src/modules/layout/components/region-suggestion-toast/` — Non-intrusive bottom-right Geo/Timezone suggestion card (`Go to India (₹ INR)` / `Stay ($)` and vice versa).
- `international_pricing.md` — User-filled USD pricing & eligibility table.

---

## 2. Local Environment & DB State
- Docker containers `medusa_postgres` (`taj_db`) and `redis` are configured locally.
- Local DB already has: `usd` in `store_currency`, `"Global (USD)"` region (`reg_01M9MZ48RCG0E6TB8MPYGQTNNH`), `"Global International"` service zone + `"International Air Express"` shipping option (`so_01M9TYPVNAMGP0NNJGJ9T63DHX`), and all 15 variant USD prices + 10 product eligibility flags applied.
- **Note on Razorpay (`medusa-plugin-razorpay-v2`):** Plugin uses `parseInt(amount, 10)` in `razorpay-base.js:183`, so `convertInrToCleanUsd` returns whole-dollar USD (`Math.max(10, Math.ceil(rawUsd))`) to match Razorpay 100%.

---

## 3. Next Steps for the New Session
1. **Implement Weight-Based International Shipping Plan:** Read and execute [INTERNATIONAL_SHIPPING_PLAN.md](file:///home/sid/client_website_done/petha/store/INTERNATIONAL_SHIPPING_PLAN.md) (title weight parsing for `400g`/`1kg`, scaled packaging tare `200g`/`250g+`, 500g slab rounding, Delhivery International + ShiprocketX + fallback rate engine, debounced postcode quote updates).
2. **End-to-End Local Verification:**
   - Restart `backend` (`npm run dev`) & `frontend` (`npm run dev`).
   - Complete a test order on `/us/checkout` (verify Razorpay amount matches `$XX.00` whole dollar, Order Confirmation screen `/us/order/confirmed/...`, Customer & Admin emails, Gift Mode note, and `/us/track-order`).
   - Sanity-check `/in` → `/in/cart` → `/in/checkout`.
2. **Production Builds:**
   - Run `cd backend && npx -y tsx scripts/verify-international.ts && npx -y tsx scripts/verify-dispatch-refund.ts && npx tsc --noEmit && npm run build`
   - Run `cd frontend && npx tsc --noEmit && npm run build`
3. **Production Deployment (when user approves):**
   - Commit & push to `origin/head`.
   - On prod: run `npx medusa exec ./scripts/seed-international-region.ts` and `apply-intl-pricing.ts` (note: check if prod variant IDs match local `taj_db` before running `apply-intl-pricing.ts`).
   - Verify Shiprocket & Razorpay international credentials in prod `.env`.
