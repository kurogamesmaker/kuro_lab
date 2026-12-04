// KURO SNS production backend connection settings.
// Supabase SDK URLs point to the Cloudflare Worker proxy; no Supabase host/key is exposed in the browser.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://api.kurosns.cc.cd/api",
  supabaseUrl: "https://api.kurosns.cc.cd",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
