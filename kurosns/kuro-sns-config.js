// KURO SNS production backend connection settings.
// Keep browser traffic same-origin; the Kurogamesmaker Worker relays it to the separate KURO SNS API account.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kurolab.cc.cd/kurosns-api/api",
  supabaseUrl: "https://kurolab.cc.cd/kurosns-api/api/supabase-proxy",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
