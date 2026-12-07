// Server-side configuration. Never import into browser code.

/** null while any of the three variables is missing: checkout falls back, endpoints answer 503. */
export function altCheckoutConfig() {
  const storeId = process.env.ALTCHECKOUT_STORE_ID?.trim();
  const secret = process.env.ALTCHECKOUT_SECRET?.trim();
  const origin = process.env.ALTCHECKOUT_ORIGIN?.trim().replace(/\/+$/, "");
  return storeId && secret && origin ? { storeId, secret, origin } : null;
}

/** Square hosted Checkout config. null while a required secret is missing (checkout falls back). */
export function squareConfig() {
  const accessToken = process.env.SQUARE_ACCESS_TOKEN?.trim();
  const locationId = process.env.SQUARE_LOCATION_ID?.trim();
  const env = (process.env.SQUARE_ENV?.trim() || "production").toLowerCase();
  const base = env === "sandbox"
    ? "https://connect.squareupsandbox.com"
    : "https://connect.squareup.com";
  return accessToken && locationId ? { accessToken, locationId, base, env } : null;
}

/** The shop's public production origin (Netlify provides URL automatically). */
export function siteUrl() {
  return (process.env.SITE_URL || process.env.URL || "").replace(/\/+$/, "") || "https://thestrikebeam.store";
}

/** Chewick Pay-by-Link config. null while any required secret is missing (checkout falls back). */
export function chewickConfig() {
  const apiKey = process.env.CHEWICK_API_KEY?.trim();
  const username = process.env.CHEWICK_USERNAME?.trim();
  const password = process.env.CHEWICK_PASSWORD?.trim();
  const base = (process.env.CHEWICK_BASE_URL?.trim() || "https://merchant-gw.chewick.com").replace(/\/+$/, "");
  const rate = Number(process.env.USD_AZN_RATE) || 1.70; // USD cents × rate = AZN qəpik
  return apiKey && username && password ? { apiKey, username, password, base, rate } : null;
}

/** Secret added to the Callback URL registered with Chewick, to verify callbacks come from Chewick. */
export function chewickCallbackSecret() {
  return process.env.CHEWICK_CALLBACK_SECRET?.trim() || "";
}
