// KURO SNS uses the existing same-zone interim API bridge.
// It applies the host-specific challenge exception and forwards to the production API Worker.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://interim-api.kurosns.cc.cd/api",
  supabaseUrl: "https://interim-api.kurosns.cc.cd",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
