// KURO SNS uses the existing account-level Cloudflare Workers.dev gateway.
// The gateway forwards API and Supabase proxy requests to the production API Worker.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-gateway.kurogamesmaker.workers.dev/api",
  supabaseUrl: "https://kuro-sns-gateway.kurogamesmaker.workers.dev",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
