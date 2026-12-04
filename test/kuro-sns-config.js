// KURO SNS temporary API bridge.
// Switch apiBase and supabaseUrl back to https://api.kurosns.cc.cd when that
// custom Worker domain is confirmed stable.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://interim-api.kurosns.cc.cd/api",
  supabaseUrl: "https://interim-api.kurosns.cc.cd",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
