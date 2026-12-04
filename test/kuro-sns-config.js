// KURO SNS test backend connection settings.
// Supabase SDK URLs point to the Cloudflare Worker proxy; no Supabase host/key is exposed in the browser.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-test-api.kuro-sns-test.workers.dev/api",
  supabaseUrl: "https://kuro-sns-test-api.kuro-sns-test.workers.dev/api/supabase-proxy",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
