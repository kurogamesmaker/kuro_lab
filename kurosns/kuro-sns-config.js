// KURO SNS production backend connection settings.
// All KURO SNS API, realtime, and Supabase proxy traffic passes through the Kurogamesmaker gateway.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://sns-api.kurolab.cc.cd/api",
  supabaseUrl: "https://sns-api.kurolab.cc.cd/api/supabase-proxy",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
