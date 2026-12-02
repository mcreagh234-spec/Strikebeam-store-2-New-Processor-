// Chewick → partner payment callback (server-to-server). Chewick posts the payment result here.
// We verify the secret query parameter, treat the order as paid only on COMPLETED, and (optionally)
// email a notification to the merchant. Idempotent per transactionId within an instance.
// Register this URL with Chewick as:  https://<domain>/api/chewick/callback?secret=<CHEWICK_CALLBACK_SECRET>
import { chewickCallbackSecret } from "./_shared/config.mjs";

export const config = { path: "/api/chewick/callback" };

const seen = new Set(); // best-effort idempotency (no DB); the Chewick merchant panel is the source of truth

async function notifyMerchant(body) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.ORDER_FROM_EMAIL;
  const to = process.env.ORDER_NOTIFY_EMAIL;
  const azn = (Number(body.amount || 0) / 100).toFixed(2);
  if (!key || !from || !to) {
    console.log("[chewick] PAID (merchant email skipped — set RESEND_API_KEY, ORDER_FROM_EMAIL, ORDER_NOTIFY_EMAIL)", { txId: body.transactionId, amount: azn + " AZN" });
    return;
  }
  const text = `Chewick payment COMPLETED\n\nAmount: ${azn} AZN\nTransaction: ${body.transactionId || ""}\nLink: ${body.linkId || ""}\nOrder: ${body.order || ""}\nRRN: ${body.rrn || ""}\nTime: ${body.datetime || ""}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject: `New paid order — ${azn} AZN`, text }),
  });
  if (!res.ok) console.error("[chewick] merchant email failed", res.status, await res.text().catch(() => ""));
}

export default async (req) => {
  // 1. Verify the callback's origin via the secret query parameter (Chewick sends no signature).
  const secret = chewickCallbackSecret();
  const given = new URL(req.url).searchParams.get("secret") || "";
  if (secret && given !== secret) return new Response("forbidden", { status: 403 });

  let body;
  try { body = await req.json(); } catch { body = null; }
  if (!body) return new Response("ok", { status: 200 });

  const txId = String(body.transactionId ?? "");
  const status = String(body.status ?? "");

  // 2. Act only on COMPLETED; ignore CREATED/PENDING/etc. Handle repeats idempotently.
  if (status === "COMPLETED" && txId && !seen.has(txId)) {
    seen.add(txId);
    try { await notifyMerchant(body); } catch (e) { console.error("[chewick] notify failed:", e); }
  } else if (status === "REVERSED") {
    console.log("[chewick] REVERSED (refund)", { txId, linkId: body.linkId });
  } else {
    console.log("[chewick] callback", { txId, status });
  }

  // 3. Always acknowledge so Chewick does not retry needlessly.
  return new Response("ok", { status: 200 });
};
