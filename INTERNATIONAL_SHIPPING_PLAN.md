# Implementation Plan: Weight-Based International Shipping (Delhivery International + ShiprocketX + Packaging Tare)

**Goal:** Replace the appearance of a static `$38.99` shipping rate with a transparent, carrier-accurate, weight-and-postcode-driven international shipping engine (matching DHL/FedEx/Delhivery/Shiprocket billing rules) that accounts for item net weight + bubble-wrap/carton tare weight + 500g slab rounding + volumetric check + hidden markup.

---

## 1. Root Cause of Current Behavior (Verified in Code)
1. **Why `$38.99` appeared even on 400g or 1kg items:**
   - In `backend/src/util/international-eligibility.ts` (`resolveItemWeightGrams`), `variant.title` (e.g. `"Taj Famous White Petha 400g"`, `"Special Agra Dalmoth 1kg"`) is **never parsed** when `variant.weight` is `null`/`0` in Medusa DB. It fell back to `500g` + `250g` tare = `750g` for every item (`500g`–`1000g` slab).
   - In `backend/src/util/delhivery.ts`, `estimateDelhiveryRates` calls `/api/kinko/v1/invoice/charges/.json`, which is **Delhivery Domestic India only** (expects 6-digit Indian PINs).
   - In `backend/src/util/international-shipping.ts`, Shiprocket International (`/v1/external/international/courier/serviceability`) was skipped locally because Shiprocket credentials/mock mode weren't active in `.env`, so it fell back to `getFallbackIntlRateInr` (`2100 + 650 = 2750 INR` + 20% = `3300 INR / 85` = `$38.82` → `$38.99`).
   - Meanwhile, Medusa Admin's `International Air Express` shipping option has a placeholder price (`38.99`) until `validate-international` overrides `deliveryMethod.amount`.

---

## 2. Target Architecture (Big-Carrier Standard)

### A. Accurate Weight & Packaging Calculation (`backend/src/util/international-eligibility.ts`)
1. **Net Weight Resolution (`resolveItemWeightGrams`):**
   Check in priority order:
   1. `item.variant.weight` (if numeric > 0)
   2. `item.variant.metadata.weight_grams` (if numeric > 0)
   3. `parseWeightGramsFromTitle(item.variant_title || item.variant?.title || item.title)` — regex parser for:
      - `kg` (e.g. `1kg`, `1.5 kg` → `1000`, `1500`)
      - `g` / `gm` / `gms` (e.g. `400g`, `800gm` → `400`, `800`)
   4. `item.product.metadata.weight_grams` (covers piece-based packs like `12 pcs` / `24 pcs` configured in Admin)
   5. Safe fallback: `500`g.

2. **Dynamic Packaging Tare Weight (`computePackagingGrams`):**
   Instead of a single flat number, scale realistically for bubble wrap + corrugated export box (configurable via `CheckoutSettings`):
   - `netGrams <= 500` → `+200g` (e.g. `400g White Petha + 200g box = 600g`)
   - `501 <= netGrams <= 1500` → `+250g` (e.g. `1000g Masala Peanuts + 250g box = 1250g`)
   - `netGrams > 1500` → `+250g + 150g * Math.ceil((netGrams - 1500) / 1000)`
   *(Or use Admin `intl_tare_weight_grams` as the base tare if overridden, scaling `+150g` per extra kg above 1.5kg.)*

3. **Volumetric Weight & Courier Slab Rounding (`computeChargeableWeightGrams`):**
   - Optional box dimensions `(L × W × H cm)` from `CheckoutSettings` (default e.g. `25 × 20 × 12` for `<=1kg`, scaled by item count): `volumetricGrams = Math.round(((L * W * H) / 5000) * 1000)`
   - `actualPackedGrams = netGrams + packagingGrams`
   - `rawChargeable = Math.max(actualPackedGrams, volumetricGrams)`
   - **Always round UP to the next 500g courier billing slab** (`Math.max(500, Math.ceil(rawChargeable / 500) * 500)`):
     - `400g` item: `400g + 200g = 600g` → billed at **`1000g` (1.0 kg slab)**
     - `1kg` item: `1000g + 250g = 1250g` → billed at **`1500g` (1.5 kg slab)**

---

### B. Multi-Carrier International Rate Engine (`backend/src/util/international-shipping.ts`)
Carrier lookup priority (with 15-min Redis cache keyed by `intl_rate:${provider}:${cc}:${postalPrefix}:${slabGrams}`):

1. **Primary — Delhivery International / Cross-Border API** (when `DELHIVERY_INTL_TOKEN` or `DELHIVERY_INTL_API_URL` is configured in `.env`):
   - Calls Delhivery's International / TransportOne rate endpoint with:
     - `origin_pincode` (`DELHIVERY_ORIGIN_PIN`, e.g. `282001` Agra)
     - `destination_country` (ISO-2, e.g. `US`, `CA`, `GB`, `AE`, `SG`)
     - `destination_zipcode` (`postalCode`)
     - `weight` (`chargeableGrams` in g or kg per endpoint spec)
     - `declared_value` (`subtotalUsd`)
   - Note: Domestic `/api/kinko/v1/invoice/charges/.json` must **never** be called for non-India countries.
   - *(Action item in new chat: verify exact Delhivery International / TransportOne endpoint path & payload from the user's Delhivery One developer docs / account.)*

2. **Secondary — ShiprocketX International API** (already implemented in `international-shipping.ts`):
   - `GET ${cfg.baseUrl}/v1/external/international/courier/serviceability` with `pickup_postcode`, `country_code`, `postal_code`, `weight: (chargeableGrams / 1000).toFixed(2)`.
   - Selects lowest valid international air courier rate (or preferred DHL/FedEx/Aramex rate).

3. **Tertiary — Deterministic Zone × 500g-Slab Fallback (`getFallbackIntlRateInr`):**
   - Used only if neither Delhivery International nor ShiprocketX is configured/reachable.
   - Uses `chargeableGrams` (500g slabs) + destination zone (Near Asia/Gulf, UK/EU, US/CA/AU/ROW) so `600g` vs `1250g` vs `2500g` always scales accurately by weight!

4. **Hidden Markup & Whole-Dollar USD Conversion:**
   - Apply `intl_shipping_markup_percent` (e.g. `+20%` silent packaging/handling margin).
   - Convert INR → whole-dollar USD (`Math.max(10, Math.ceil(markedUpInr / usdInrRate))`) so `medusa-plugin-razorpay-v2` (`parseInt` behavior) matches `cart.total` 100%.

---

## 3. API & Frontend Updates
1. **`POST /store/shipping/international-quote` (`backend/src/api/store/shipping/international-quote/route.ts`):**
   - Return full weight breakdown:
     - `net_weight_grams`
     - `packaging_weight_grams`
     - `packed_weight_grams` (`net + packaging`)
     - `chargeable_weight_grams` (rounded-up 500g slab)
     - `shipping_usd`, `free_shipping_applied`, `carrier_label`, `estimated_days`, `source`
   - Require `country_code` + `postal_code` (or use country-level estimate until `postal_code` is entered, re-fetching immediately on `postal_code` blur/change).
2. **`POST /store/carts/:id/validate-international` (`backend/src/api/store/carts/[id]/validate-international/route.ts`):**
   - Pass `body.postal_code` as well as `cart.shipping_address.postal_code` when syncing `deliveryMethod.amount` and running `refreshPaymentCollectionForCartWorkflow`.
3. **Frontend Checkout (`frontend/src/modules/checkout/components/unified-checkout-form/index.tsx`):**
   - Debounce `postal_code` changes (`400ms`) before calling `/store/shipping/international-quote` so typing a ZIP/Postal Code smoothly recalculates without spamming requests.
   - Display the weight clearly in Section 3: e.g. `Packed weight: 600g (400g items + 200g export box) • Billed 1.0 kg Air Slab`.
   - Never display raw `$38.99` placeholder from Medusa `shippingMethods[0].amount` on international checkouts — always display the live `intlQuote.shipping_usd` once calculated.

---

## 4. Verification & Test Cases (To Add in `backend/scripts/verify-international.ts`)
1. `400g` White Petha → `net=400g`, `packaging=200g`, `packed=600g`, `chargeable=1000g` (1.0 kg slab).
2. `1kg` Masala Peanuts (`variant_title` fallback when `variant.weight` is null) → `net=1000g`, `packaging=250g`, `packed=1250g`, `chargeable=1500g` (1.5 kg slab).
3. `2 × 800g` Kesar Petha → `net=1600g`, `packaging=400g`, `packed=2000g`, `chargeable=2000g` (2.0 kg slab).
4. Different countries & weights produce distinct, monotonically increasing whole-dollar USD quotes (`600g < 1250g < 2500g`).
5. Delhivery International mock/live adapter + ShiprocketX fallback + slab fallback all return valid whole-dollar USD amounts matching `medusa-plugin-razorpay-v2`.
