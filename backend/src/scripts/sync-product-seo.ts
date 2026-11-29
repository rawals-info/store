import type { ExecArgs, IProductModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

interface ProductSeoSpec {
  title: string
  description: string
  seo_title: string
  seo_description: string
  seo_keywords: string[]
}

const PRODUCT_SPECS: Record<string, ProductSeoSpec> = {
  "white-petha": {
    title: "Taj Famous White Petha",
    seo_title: "Buy Authentic Agra White Petha Online | Taj Petha",
    seo_description:
      "Order original Agra Safed Petha made fresh daily with pure ash gourd & cane sugar. Zero bleach, 30-day vacuum freshness. Free delivery ₹500+.",
    seo_keywords: [
      "buy white petha online",
      "original agra safed petha",
      "dry agra petha online",
      "agra famous petha",
    ],
    description: `## Original Agra Safed Petha — Crisp Outside, Tender Inside

Handcrafted daily in Agra by heritage halwais using hand-picked winter melon (ash gourd) and sulfur-free cane sugar — never bleached and made with zero artificial preservatives. Loved across India for its clean, delicate sweetness and signature Agra crunch.

* **Key Ingredients:** Fresh Agra White Ash Gourd (Petha), Sulfur-Free Cane Sugar, Natural Rose Water
* **Freshness & Packing:** Food-grade vacuum-sealed pack with **30-day shelf life** at room temperature
* **Dietary & Quality:** 100% Pure Vegetarian • Zero Synthetic Dyes or Chemical Bleach • FSSAI Reg. 22725113001738
* **Perfect For:** Daily prasad & family dessert, festive gifting, train/flight travel, and post-meal sweet cravings`,
  },
  "kesar-dry-petha": {
    title: "Kesar Dry Petha",
    seo_title: "Buy Kesar Dry Petha Online (Real Saffron) | Taj Petha",
    seo_description:
      "Fresh Agra Kesar Dry Petha infused with aromatic saffron strands & cardamom. Dry-cured, travel-friendly, 30-day shelf life. Free shipping ₹500+.",
    seo_keywords: [
      "buy kesar dry petha online",
      "agra kesar petha",
      "saffron petha online",
    ],
    description: `## Agra Kesar Dry Petha — Saffron & Cardamom Infused

Slow-simmered chunks of tender Agra ash gourd infused with golden saffron and fragrant green cardamom, then sun-dried into crisp, non-sticky crystal bites. Rich aroma, firm travel-friendly bite, and authentic royal Agra flavor.

* **Key Ingredients:** Fresh Ash Gourd, Cane Sugar, Kashmiri Saffron Infusion, Green Cardamom (Elaichi)
* **Freshness & Packing:** Vacuum-sealed airtight box locking peak crunch for **30 days**
* **Dietary & Quality:** 100% Pure Vegetarian • Non-Sticky Travel-Friendly Sweet • FSSAI Certified
* **Perfect For:** Diwali & Rakhi gift hampers, wedding return favors, and long-distance gifting`,
  },
  "kesar-angoori-petha": {
    title: "Kesar Angoori Petha",
    seo_title: "Buy Juicy Kesar Angoori Petha Online | Taj Petha Agra",
    seo_description:
      "Soft, syrup-kissed Agra Kesar Angoori Petha pearls infused with saffron & cardamom. Hygienically vacuum-packed for India-wide delivery.",
    seo_keywords: [
      "buy angoori petha online",
      "kesar angoori petha agra",
      "juicy saffron petha online",
    ],
    description: `## Kesar Angoori Petha — Bite-Sized Juicy Saffron Pearls

Miniature, melt-in-the-mouth petha pearls steeped in golden kesar-elaichi syrup. Unlike hard dry sweets, Kesar Angoori Petha delivers a soft, juicy burst of traditional Agra halwai richness in every spoonful.

* **Key Ingredients:** Tender Ash Gourd Pearls, Cane Sugar Syrup, Saffron, Natural Cardamom Extract
* **Freshness & Packing:** Leak-proof double-sealed tub packed fresh daily in Agra
* **Storage Tip:** Best enjoyed chilled; refrigerate after opening
* **Perfect For:** Housewarmings, pooja celebrations, and fans of soft juicy Indian mithai`,
  },
  "pan-petha": {
    title: "Paan Petha",
    seo_title: "Buy Original Agra Paan Petha Online | Taj Petha",
    seo_description:
      "Refreshing Agra Paan Petha stuffed with sweet gulkand, fennel & elaichi. An iconic after-meal mukhwas sweet delivered fresh across India.",
    seo_keywords: [
      "buy paan petha online",
      "agra gulkand paan petha",
      "betel leaf petha sweet",
    ],
    description: `## Signature Agra Paan Petha — Gulkand & Fennel Filling

Soft Agra ash gourd wrapped in aromatic betel-leaf notes and filled with cooling rose-petal gulkand, roasted saunf (fennel), and green cardamom. Crisp aroma outside with a luscious, refreshing center.

* **Key Ingredients:** Fresh Ash Gourd, Cane Sugar, Rose Petal Gulkand, Roasted Fennel, Elaichi, Food-Grade Betel Essence
* **Freshness & Packing:** Hygienically sealed in Agra for safe nationwide express air transit
* **Dietary & Quality:** 100% Pure Vegetarian • Zero Tobacco / Supari • FSSAI Certified
* **Perfect For:** Post-dinner mouth freshener, dinner-party dessert platter, and unique Indian gifting`,
  },
  "lal-petha": {
    title: "Lal Petha",
    seo_title: "Buy Traditional Agra Lal Petha Online | Taj Petha",
    seo_description:
      "Authentic slow-caramelized Agra Lal Petha with warm jaggery-like depth & elaichi notes. Fresh batch dispatch daily across India.",
    seo_keywords: [
      "buy lal petha online",
      "agra laal petha",
      "jaggery petha online",
    ],
    description: `## Traditional Agra Lal Petha — Warm Caramelized Classic

Crafted using the heirloom Agra slow-caramelization technique that naturally turns white ash gourd a rich amber-red hue with deep, mellow jaggery-like warmth — without synthetic red dyes.

* **Key Ingredients:** Hand-Cut Agra Ash Gourd, Unrefined Sugar/Jaggery Notes, Green Cardamom
* **Freshness & Packing:** Vacuum-sealed to preserve moist tenderness for **30 days**
* **Dietary & Quality:** 100% Pure Vegetarian • Zero Artificial Color • FSSAI Certified
* **Perfect For:** Connoisseurs of old-style Agra sweets and winter festive hampers`,
  },
  "chocolate-petha": {
    title: "Chocolate Petha",
    seo_title: "Buy Gourmet Chocolate Petha Online | Taj Petha Agra",
    seo_description:
      "Soft traditional Agra Petha coated in rich dark cocoa. Loved by kids & youth — India's favorite fusion sweet packed fresh daily.",
    seo_keywords: [
      "buy chocolate petha online",
      "chocolate coated agra petha",
      "fusion indian sweets online",
    ],
    description: `## Gourmet Chocolate Petha — Agra Heritage Meets Rich Cocoa

Juicy, delicate Agra ash gourd generously enrobed in velvety dark cocoa — balancing traditional Indian mithai texture with rich chocolate indulgence that both kids and adults finish in minutes.

* **Key Ingredients:** Fresh Agra Ash Gourd, Cane Sugar, Rich Cocoa & Dark Chocolate Coating
* **Freshness & Packing:** Individually cushioned & sealed in food-grade packs for damage-free delivery
* **Dietary & Quality:** 100% Pure Vegetarian • Eggless • Prepared Daily in Agra
* **Perfect For:** Birthday treats, kids' snack boxes, Rakhi hampers, and modern festive gifting`,
  },
  dalmoth: {
    title: "Special Agra Dalmoth",
    seo_title: "Buy Original Agra Dalmoth Namkeen Online | Taj Petha",
    seo_description:
      "Crispy Agra Dalmoth made with fried whole masoor, sev, roasted cashews & secret halwai spices. Zero palm oil. Free shipping ₹500+.",
    seo_keywords: [
      "buy agra dalmoth online",
      "special dalmoth namkeen",
      "crispy masala dalmoth agra",
    ],
    description: `## Special Agra Dalmoth — Crispy Spiced Masoor & Cashew Blend

Agra's legendary tea-time namkeen crafted in small batches with whole brown lentils (masoor), ultra-fine besan sev, crunchy roasted cashews, melon seeds, and freshly ground black pepper-clove masala.

* **Key Ingredients:** Whole Masoor Dal, Besan Sev, Roasted Cashews, Muskmelon Seeds, Rock Salt & Heritage Garam Masala
* **Freshness & Packing:** Nitro/airtight zip-sealed pack locking crispness for weeks
* **Dietary & Quality:** 100% Pure Vegetarian • Authentic Halwai Recipe • Zero Artificial Colors
* **Perfect For:** Evening masala chai, pairing with sweet Safed Petha, and festive snack bowls`,
  },
  "masala-peanuts": {
    title: "Special Masala Peanuts",
    seo_title: "Buy Crunchy Masala Peanuts Online | Taj Petha Agra",
    seo_description:
      "Crunchy besan-coated spiced groundnuts with tangy halwai masala. Freshly roasted in Agra, sealed crispy for India-wide delivery.",
    seo_keywords: [
      "buy masala peanuts online",
      "agra crispy masala peanuts",
      "spicy coated peanuts namkeen",
    ],
    description: `## Special Masala Peanuts — Crisp Besan Coat & Tangy Halwai Spice

Bold, crunchy Gujarat-style groundnuts double-coated in crisp chickpea batter infused with dry mango (amchur), roasted cumin, clove, and Kashmiri red chili — fried fresh in small Agra batches.

* **Key Ingredients:** Whole Roasted Peanuts, Besan (Gram Flour), Amchur, Cumin, Black Salt & Spice Blend
* **Freshness & Packing:** Sealed airtight in food-grade pouches for lasting crunch
* **Dietary & Quality:** 100% Pure Vegetarian • High-Protein Evening Crunch • Zero Preservatives
* **Perfect For:** Chai-time snacking, road trips, office desks, and evening platters`,
  },
  combo: {
    title: "Agra Petha & Dalmoth Tasting Combo",
    seo_title: "Buy Agra Petha & Dalmoth Combo Box Online | Taj Petha",
    seo_description:
      "Sweet + savoury Agra combo! Enjoy refreshing Paan Petha paired with crispy Special Agra Dalmoth namkeen — ideal for family sharing & gifting.",
    seo_keywords: [
      "agra petha dalmoth combo",
      "petha namkeen gift box online",
      "taj petha combo pack",
    ],
    description: `## Agra Sweet & Savoury Combo — Petha + Crispy Dalmoth Namkeen

Can't choose between sweet mithai and crunchy namkeen? Our classic Agra pairing brings together refreshing gulkand-filled **Paan Petha** alongside tangy, cashew-studded **Special Agra Dalmoth** in one value box.

* **What's Inside:** Handcrafted Agra Paan Petha + Crispy Special Agra Dalmoth Namkeen
* **Why This Pairing Works:** The cool sweetness of Agra Petha balances the warm peppery crunch of Dalmoth — how Agra locals enjoy it
* **Freshness & Packing:** Separate airtight sealed packs boxed together for gifting & travel
* **Perfect For:** First-time tasters, house-party hosts, and quick thoughtful gifts`,
  },
}

export default async function syncProductSeo({ container }: ExecArgs) {
  const productService = container.resolve<IProductModuleService>(Modules.PRODUCT)
  const products = await productService.listProducts({}, { take: 100 })

  console.log(`[sync-product-seo] Found ${products.length} products`)

  for (const product of products) {
    const handle = String(product.handle || "")

    if (handle === "test" || product.title?.toLowerCase() === "test") {
      if (product.status !== "draft") {
        await productService.updateProducts(product.id, { status: "draft" as any })
        console.log(`[sync-product-seo] Set test product (${product.id}) -> draft`)
      }
      continue
    }

    const spec = PRODUCT_SPECS[handle]
    if (!spec) {
      console.log(`[sync-product-seo] Skipped unmapped handle: ${handle}`)
      continue
    }

    await productService.updateProducts(product.id, {
      title: spec.title,
      description: spec.description,
      metadata: {
        ...(product.metadata || {}),
        seo_title: spec.seo_title,
        seo_description: spec.seo_description,
        seo_keywords: spec.seo_keywords,
      },
    })
    console.log(`[sync-product-seo] Updated ${handle} -> "${spec.title}"`)
  }

  console.log("[sync-product-seo] Complete.")
}
