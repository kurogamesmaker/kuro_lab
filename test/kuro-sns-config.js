// KURO SNS temporary API bridge.
// Switch apiBase and supabaseUrl back to https://api.kurosns.cc.cd when that
// custom Worker domain is confirmed stable.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-interim-api.kuro-sns-test.workers.dev/api",
  supabaseUrl: "https://kuro-sns-interim-api.kuro-sns-test.workers.dev",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
