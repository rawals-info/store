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
    seo_title: "Buy Original Agra White Petha Online | Taj Petha",
    seo_description:
      "Fresh Agra Safed Petha made daily from pure ash gourd & cane sugar without chemical bleach. 30-day shelf life, 20% OFF (SWEET20) + Free Shipping ₹500+.",
    seo_keywords: [
      "buy white petha online",
      "original agra safed petha",
      "dry agra petha online",
      "vrat petha sweet",
    ],
    description: `Made fresh every morning in our Agra kitchen using ripe white ash gourd (petha kaddu) and pure cane sugar, without fitkari/alum bleaching or artificial shine. You get a light, crisp sugar crust on the outside and a clean, tender bite inside.

## Why Real Agra Safed Petha Looks Slightly Translucent
Many roadside or bulk market pethas look bright chalk-white because they are bleached with harsh chemicals. Our halwaais cure fresh ash gourd in food-grade chuna (lime water) and cook it in single-thread cane sugar syrup so the pieces stay naturally off-white, soft-centered, and gentle on the stomach.

## Pack Sizes, Calories & Fasting (Vrat) Suitability
* **400g Pack (approx. 10–12 pieces):** Good for 2–3 people or trying Agra petha for the first time.
* **800g Family Box (approx. 20–24 pieces):** Best value for family dessert, prasad, and clears the ₹500 Free Express Shipping mark.
* **Pure Vegetarian & Vrat Friendly:** Contains only ash gourd, cane sugar, and natural rose water — zero grains, zero dairy/mawa, and zero preservatives, so it is widely eaten during Navratri, Ekadashi, and Shivratri fasts (~55–65 kcal per piece, <0.5g fat).

## Storage & Travel Tips
Because dry white petha is naturally low-moisture, it travels safely across India in hot or humid weather and stays fresh for **30 days at room temperature** in our sealed box. Once opened, store in an airtight steel or glass container away from moisture. For classic Agra contrast, pair a piece of sweet Safed Petha with our spicy [Special Agra Dalmoth](/in/products/dalmoth).`,
  },
  "kesar-dry-petha": {
    title: "Kesar Dry Petha",
    seo_title: "Buy Kesar Dry Petha Online (Real Saffron) | Taj Petha",
    seo_description:
      "Original Agra Kesar Dry Petha cooked with real saffron strands & crushed elaichi. Non-sticky, 30-day shelf life, 20% OFF (SWEET20) + Free Shipping ₹500+.",
    seo_keywords: [
      "buy kesar dry petha online",
      "agra kesar petha",
      "saffron dry petha",
    ],
    description: `Slow-cooked cubes of Agra white ash gourd steeped in real Kashmiri saffron strands and freshly crushed green cardamom (elaichi), then dried to a firm, non-sticky golden finish. It gives you the clean sweetness of [Taj Famous White Petha](/in/products/white-petha) with a warm festive aroma.

## How It Differs From Syrupy Kesar Petha
Unlike angoori petha that sits in sugar syrup, Kesar Dry Petha is sun-and-air dried so there is no dripping syrup on your hands or luggage. Each cube holds a light sugar crust outside while staying soft when you bite in.

## Gifting, Travel & Storage Details
* **Zero Artificial Yellow Dye:** Color comes from real saffron steeped in warm syrup, not synthetic food coloring.
* **Travel & Gifting Ready:** Packed in food-grade vacuum-sealed boxes that easily survive 3–5 day courier transit to Mumbai, Bangalore, Hyderabad, or Kerala without leaking.
* **Shelf Life:** Stays fresh for **30 days** at room temperature in a cool, dry place. Keep the box tightly closed after opening so humidity does not soften the sugar crust.

Prefer a soft, syrup-filled saffron sweet instead? Try our [Kesar Angoori Petha](/in/products/kesar-angoori-petha).`,
  },
  "kesar-angoori-petha": {
    title: "Kesar Angoori Petha",
    seo_title: "Buy Juicy Kesar Angoori Petha Online | Taj Petha Agra",
    seo_description:
      "Soft bite-sized Agra Kesar Angoori Petha soaked in saffron & cardamom syrup. Leak-proof tub, 20% OFF (SWEET20) + Express Air Shipping across India.",
    seo_keywords: [
      "buy angoori petha online",
      "kesar angoori petha agra",
      "juicy kesar petha online",
    ],
    description: `Bite-sized, grape-shaped pearls of tender ash gourd soaked in golden saffron and green cardamom syrup. If you prefer juicy, melt-in-the-mouth mithai over dry sweets, Kesar Angoori Petha is Agra's most popular dessert bowl sweet.

## Packed Leak-Proof for Outstation Delivery
Shipping syrupy sweets across India usually risks spills, so we pack every batch in a heat-sealed, leak-proof food-grade tub cushioned inside our shipping box. Orders dispatch fresh from Agra daily via Air Express.

## Serving & Storage Guide
* **Best Served Chilled:** Refrigerate for 1–2 hours before serving; chilled angoori petha tastes lighter and brings out the elaichi and saffron notes.
* **Shelf Life:** Lasts **20–25 days** sealed; once opened, keep refrigerated and finish within 10–12 days using a clean, dry spoon.
* **100% Pure Veg & Dairy-Free:** Made with ash gourd, cane sugar syrup, saffron, and cardamom — lighter after dinner than fried khoya sweets like gulab jamun.

Want a dry, travel-friendly saffron option instead? Check out [Kesar Dry Petha](/in/products/kesar-dry-petha).`,
  },
  "pan-petha": {
    title: "Paan Petha",
    seo_title: "Buy Original Agra Paan Petha Online | Taj Petha",
    seo_description:
      "Fresh Agra Paan Petha stuffed with rose gulkand, roasted fennel (saunf) & cardamom. Zero tobacco/supari. 20% OFF (SWEET20) + Free Shipping ₹500+.",
    seo_keywords: [
      "buy paan petha online",
      "agra gulkand paan petha",
      "paan petha sweet online",
    ],
    description: `Soft Agra ash gourd flavored with fresh betel leaf notes and hand-stuffed with cooling rose-petal gulkand, roasted fennel seeds (saunf), and green cardamom. It works both as a sweet mithai and as a refreshing after-dinner mukhwas.

## What Is Inside Each Piece
* **100% Tobacco-Free & Supari-Free:** Safe for children, elders, and family guests — only pure gulkand, fennel, coconut/cardamom notes, and fresh ash gourd.
* **Balanced Sweetness:** The herbal coolness of betel leaf and roasted saunf cuts through the sugar syrup so it never feels overly sweet after heavy meals.
* **Best For Dinner Parties & Gifting:** A favorite centerpiece for family dinners, festivals, and return-gift hampers — or grab it paired with spicy namkeen in our [Agra Petha & Dalmoth Tasting Combo](/in/products/combo).

## Freshness & Care
Sealed fresh in Agra and dispatched in cushioned trays so the stuffed pieces keep their shape during transit. Store in a cool, dry place (or refrigerate in peak summer) and consume within **20–25 days**.`,
  },
  "lal-petha": {
    title: "Lal Petha",
    seo_title: "Buy Traditional Agra Lal Petha Online | Taj Petha",
    seo_description:
      "Authentic slow-caramelized Agra Lal Petha with warm jaggery-like depth & elaichi. Zero artificial red dye. 20% OFF (SWEET20) + Free Shipping ₹500+.",
    seo_keywords: [
      "buy lal petha online",
      "agra laal petha",
      "red agra petha online",
    ],
    description: `Old-style Agra Lal Petha made by slowly cooking ash gourd in thick sugar syrup until it naturally caramelizes into a warm amber-red color with rich jaggery-like depth and green cardamom aroma.

## Natural Caramelization — No Synthetic Red Color
Unlike cheap red sweets colored with artificial dyes, real Agra Lal Petha gets its deep reddish-brown hue from slow heat and time in the kadhai. The texture is slightly softer and richer than [Taj Famous White Petha](/in/products/white-petha), making it especially popular with elders and winter sweet lovers.

## Pack Details & Shelf Life
* **Ingredients:** Fresh Agra ash gourd, cane sugar/jaggery caramelization, and crushed green cardamom.
* **100% Pure Vegetarian & FSSAI Certified:** Prepared daily in small batches with zero synthetic preservatives.
* **Storage:** Vacuum-sealed to stay moist and fresh for **30 days** at room temperature; store in an airtight jar after opening.

Looking for a savoury crunch to balance the deep caramelized sweetness? Pair it with [Special Agra Dalmoth](/in/products/dalmoth).`,
  },
  "chocolate-petha": {
    title: "Chocolate Petha",
    seo_title: "Buy Gourmet Chocolate Petha Online | Taj Petha Agra",
    seo_description:
      "Soft Agra Petha coated in rich dark cocoa. Kid-friendly eggless fusion mithai packed fresh daily. 20% OFF (SWEET20) + Free Shipping ₹500+.",
    seo_keywords: [
      "buy chocolate petha online",
      "chocolate agra petha",
      "eggless chocolate mithai online",
    ],
    description: `Traditional soft Agra petha coated generously in rich dark cocoa — combining the juicy, light bite of ash gourd with smooth chocolate flavor that kids and young adults finish before regular mithai.

## Why Families Order Chocolate Petha
* **100% Eggless & Pure Vegetarian:** Crafted from fresh Agra ash gourd and cocoa coating, making it safe for pooja days and vegetarian households.
* **Less Heavy Than Fudge or Brownies:** Because the center is pure ash gourd instead of butter or flour, it feels much lighter while still satisfying chocolate cravings.
* **Cushioned Packing:** Each pack is sealed and cushioned to protect the cocoa coating during Air Express transit across India.

## Storage Tip (Especially in Warm Cities)
If you live in Mumbai, Chennai, Hyderabad, or Kerala during hot months, refrigerate the pack for **20–30 minutes** upon delivery so the cocoa shell firms back up cleanly. Best enjoyed within **25 days**.`,
  },
  dalmoth: {
    title: "Special Agra Dalmoth",
    seo_title: "Buy Original Agra Dalmoth Namkeen Online | Taj Petha",
    seo_description:
      "Crispy Agra Dalmoth made with fried whole masoor dal, fine sev, roasted cashews & black pepper masala. Zero palm oil. 20% OFF (SWEET20).",
    seo_keywords: [
      "buy agra dalmoth online",
      "special dalmoth namkeen",
      "original agra dalmoth",
    ],
    description: `Agra's classic spicy namkeen made in small batches with crisp fried whole brown lentils (masoor dal), hair-fine besan sev, roasted whole cashews, melon seeds (magaz), and freshly ground black pepper-clove masala.

## What Sets Authentic Agra Dalmoth Apart
True Agra dalmoth is not a generic store-bought chivda mix. The masoor dal is soaked, dried, and fried crisp without turning hard on the teeth, then tossed warm with a fragrant spice blend of black pepper, clove, dry ginger, and amchur — prepared with **zero palm oil** and zero artificial yellow color.

## Taste Profile, Pairing & Shelf Life
* **Spice Level:** Medium-spicy, peppery warmth (not overly chili-hot) with rich nutty crunch from cashews and magaz seeds.
* **Classic Agra Way to Eat:** Serve alongside evening masala chai, or eat a spoonful of Dalmoth right after a piece of [Taj Famous White Petha](/in/products/white-petha) — or get both together in our [Agra Petha & Dalmoth Tasting Combo](/in/products/combo).
* **Freshness:** Sealed in airtight food-grade pouches to stay crisp for **45 days**; zip or transfer to an airtight jar after opening.`,
  },
  "masala-peanuts": {
    title: "Special Masala Peanuts",
    seo_title: "Buy Crispy Masala Peanuts Online | Taj Petha Agra",
    seo_description:
      "Crunchy besan-coated spiced groundnuts with tangy halwai amchur & cumin masala. Freshly fried in small Agra batches. 20% OFF (SWEET20).",
    seo_keywords: [
      "buy masala peanuts online",
      "crispy sing bhujia peanuts",
      "spicy coated peanuts namkeen",
    ],
    description: `Whole bold groundnuts double-coated in crisp chickpea flour (besan) batter and tossed in tangy Agra halwai masala with dry mango (amchur), roasted cumin, clove, black salt, and Kashmiri chili.

## Built for Clean Crunch — Never Soggy or Oily
Each peanut is coated evenly so the besan shell stays light, airy, and snappy rather than thick and greasy. Fried fresh in small batches in Agra with **zero palm oil** and zero artificial flavorings.

## Great For Travel, Chai & Office Snacking
* **High-Protein Tea-Time Crunch:** A filling savoury snack for 5 PM chai, road trips, or office desk jars.
* **Pair With Sweets:** Balances out sweet festive platters alongside [Kesar Dry Petha](/in/products/kesar-dry-petha) or [Special Agra Dalmoth](/in/products/dalmoth).
* **Shelf Life:** Stays crisp for **45 days** sealed; store in an airtight container once opened.`,
  },
  combo: {
    title: "Agra Petha & Dalmoth Tasting Combo",
    seo_title: "Buy Agra Petha & Dalmoth Combo Box Online | Taj Petha",
    seo_description:
      "Best-selling sweet & savoury Agra combo: refreshing gulkand Paan Petha paired with crispy Special Agra Dalmoth namkeen. 20% OFF (SWEET20).",
    seo_keywords: [
      "agra petha dalmoth combo",
      "petha namkeen gift box online",
      "taj petha combo pack",
    ],
    description: `In Agra, locals rarely eat sweet petha without a savoury crunch alongside it. This tasting combo pairs our refreshing gulkand-filled [Paan Petha](/in/products/pan-petha) with our peppery, cashew-studded [Special Agra Dalmoth](/in/products/dalmoth) in one convenient box.

## Why Customers Love This Combo
* **Sweet + Savoury Balance:** The cooling rose gulkand and roasted fennel inside Paan Petha pair naturally with the warm black-pepper and masoor crunch of Agra Dalmoth.
* **Separately Sealed Inside:** Both items are individually airtight-packed so the namkeen stays 100% crisp and never absorbs moisture from the petha.
* **Ready for Gifting & First-Time Tasters:** Ideal if you are ordering from Taj Petha for the first time, hosting guests, or sending a thoughtful festive gift box across India.

Looking for classic plain white petha too? Add a box of [Taj Famous White Petha](/in/products/white-petha) to unlock Free Express Shipping above ₹500.`,
  },
}

async function pingIndexNow(urls: string[]) {
  const key = process.env.INDEXNOW_KEY
  if (!key || urls.length === 0) return
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: "tajpetha.in",
        key,
        keyLocation: `https://tajpetha.in/${key}.txt`,
        urlList: urls,
      }),
    })
    console.log(`[IndexNow] Pinged ${urls.length} URLs -> HTTP ${res.status}`)
  } catch (err: any) {
    console.warn("[IndexNow] Skipped:", err?.message || err)
  }
}

export default async function syncProductSeo({ container }: ExecArgs) {
  const productService = container.resolve<IProductModuleService>(Modules.PRODUCT)
  const products = await productService.listProducts({}, { take: 100 })

  console.log(`[sync-product-seo] Found ${products.length} products`)
  const updatedUrls: string[] = []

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
    updatedUrls.push(`https://tajpetha.in/in/products/${handle}`)
    console.log(`[sync-product-seo] Updated ${handle} -> "${spec.title}"`)
  }

  await pingIndexNow(updatedUrls)
  console.log("[sync-product-seo] Complete.")
}
