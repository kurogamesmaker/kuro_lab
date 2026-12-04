// KURO SNS production backend connection settings.
// Supabase SDK URLs point to the Cloudflare Worker proxy; no Supabase host/key is exposed in the browser.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: window.location.origin + "/kurosns-api/api",
  supabaseUrl: window.location.origin + "/kurosns-api",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
