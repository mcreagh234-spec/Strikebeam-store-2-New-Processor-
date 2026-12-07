// Checkout: the browser POSTs which items (never prices); this prices them from catalog.json,
// creates a Square hosted Checkout (Payment Link) for the order, and returns { url } to redirect
// to, or { unavailable: true } to fall back. Square hosts the card entry (PCI handled by Square)
// and settles in USD. Amounts always come from the catalog, never the browser.
import { squareConfig, siteUrl } from "./_shared/config.mjs";
import { resolveVariant, CAT } from "./_shared/catalog.mjs";
import { randomUUID } from "node:crypto";

export const config = { path: "/api/checkout" };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  const unavailable = () => json({ unavailable: true });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const cfg = squareConfig();
  if (!cfg) return unavailable();

  let payload;
  try { payload = await req.json(); } catch { return unavailable(); }

  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  if (!rawItems.length) return unavailable();

  const currency = CAT.store?.currency || "USD";
  const lineItems = [];
  for (const it of rawItems) {
    const product_id = String(it.product_id ?? "");
    const variant_id = it.variant_id == null || it.variant_id === "" ? null : String(it.variant_id);
    const quantity = Math.max(1, Math.min(1000, parseInt(it.quantity, 10) || 1));
    const v = resolveVariant(product_id, variant_id);
    if (!v) continue;
    lineItems.push({
      name: (v.variant_title ? `${v.name} – ${v.variant_title}` : v.name).slice(0, 500),
      quantity: String(quantity),
      base_price_money: { amount: v.unit_price, currency }, // unit_price is in cents, from catalog
    });
  }
  if (!lineItems.length) return unavailable();

  const body = {
    idempotency_key: randomUUID(),
    order: {
      location_id: cfg.locationId,
      line_items: lineItems,
    },
    checkout_options: {
      redirect_url: siteUrl() + "/success.html",
      ask_for_shipping_address: true,
      accepted_payment_methods: { apple_pay: true, google_pay: true, cash_app_pay: true },
    },
  };

  try {
    const r = await fetch(cfg.base + "/v2/online-checkout/payment-links", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + cfg.accessToken,
        "Content-Type": "application/json",
        "Square-Version": "2025-01-23",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(9000),
    });
    const data = await r.json().catch(() => null);
    const url = data?.payment_link?.url;
    if (url) return json({ url });
    console.error("[square] no payment_link url; HTTP " + r.status, JSON.stringify(data?.errors || data || {}));
    return unavailable();
  } catch (e) {
    console.error("[square] checkout failed:", e);
    return unavailable();
  }
};
