// KURO SNS API gateway hosted on the Kurogamesmaker Cloudflare account.
// The workers.dev hostname avoids the zone-wide Bot Fight Mode on kurolab.cc.cd.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-gateway.kurogamesmaker.workers.dev/api",
  supabaseUrl: "https://kuro-sns-gateway.kurogamesmaker.workers.dev",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
