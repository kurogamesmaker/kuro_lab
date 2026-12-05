// KURO SNS API gateway hosted on the Kurogamesmaker Cloudflare account.
// Requests pass through sns-api.kurolab.cc.cd before reaching the production
// KURO SNS Worker at api.kurosns.cc.cd.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://sns-api.kurolab.cc.cd/api",
  supabaseUrl: "https://sns-api.kurolab.cc.cd",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
