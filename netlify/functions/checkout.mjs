// Checkout: the browser POSTs which items (never prices); this prices them from catalog.json,
// creates a Chewick Pay-by-Link for the order (USD → AZN), and returns { url } to redirect to,
// or { unavailable: true } to fall back. Amounts are converted to AZN qəpik (Chewick is AZN-only).
import { chewickConfig } from "./_shared/config.mjs";
import { resolveVariant, CAT } from "./_shared/catalog.mjs";

export const config = { path: "/api/checkout" };

const FAIL_MS = 10 * 60 * 1000;
let failedUntil = 0; // per instance: remember a failure for 10 minutes

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  const unavailable = () => json({ unavailable: true });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const cfg = chewickConfig();
  if (!cfg || Date.now() < failedUntil) return unavailable();

  let payload;
  try { payload = await req.json(); } catch { return unavailable(); }

  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  if (!rawItems.length) return unavailable();

  // USD cents × rate = AZN qəpik (e.g. 6900 cents × 1.70 = 11730 qəpik = 117.30 AZN).
  const toQapik = (usdCents) => Math.max(1, Math.round(usdCents * cfg.rate));

  const items = [];
  for (const it of rawItems) {
    const product_id = String(it.product_id ?? "");
    const variant_id = it.variant_id == null || it.variant_id === "" ? null : String(it.variant_id);
    const quantity = Math.max(1, Math.min(1000, parseInt(it.quantity, 10) || 1));
    const v = resolveVariant(product_id, variant_id);
    if (!v) continue;
    items.push({
      name: (v.variant_title ? `${v.name} – ${v.variant_title}` : v.name).slice(0, 120),
      amount: toQapik(v.unit_price),
      quantity,
      ...(v.image ? { imageUrl: v.image } : {}),
    });
  }
  if (!items.length) return unavailable();

  const validTo = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10); // yyyy-MM-dd, +3 days

  try {
    // 1. Authenticate → JWT
    const loginRes = await fetch(cfg.base + "/v1/merchant/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": cfg.apiKey },
      body: JSON.stringify({ username: cfg.username, password: cfg.password }),
      signal: AbortSignal.timeout(8000),
    });
    const loginData = loginRes.ok ? await loginRes.json().catch(() => null) : null;
    const jwt = loginData?.data;
    if (!jwt) throw new Error("login failed, HTTP " + loginRes.status);

    // 2. Create a single-use (DYNAMIC) payment link for this order
    const linkRes = await fetch(cfg.base + "/v1/payment/links", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": cfg.apiKey,
        "X-Access-Token": "Bearer " + jwt,
      },
      body: JSON.stringify({
        name: ((CAT.store?.name ?? "Order") + " order").slice(0, 120),
        linkType: "DYNAMIC",
        transactionCountLimit: 1,
        validTo,
        items,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const linkData = linkRes.ok ? await linkRes.json().catch(() => null) : null;
    const link = linkData?.data ?? linkData; // response may be wrapped in { data } or raw
    const url = link?.paymentUrl;
    if (url) return json({ url });
    throw new Error("no paymentUrl, HTTP " + linkRes.status);
  } catch (e) {
    failedUntil = Date.now() + FAIL_MS;
    console.error("[chewick] checkout failed:", e);
    return unavailable();
  }
};
