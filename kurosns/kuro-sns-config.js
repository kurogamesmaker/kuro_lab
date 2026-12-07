// KURO SNS production backend connection settings.
// Route API and Supabase SDK traffic through the dedicated Cloudflare SNS gateway.
const KURO_SNS_GATEWAY = "https://sns-api.kurolab.cc.cd";
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: KURO_SNS_GATEWAY + "/api",
  supabaseUrl: KURO_SNS_GATEWAY + "/api/supabase-proxy",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
