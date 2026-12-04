// KURO SNS test environment API connection settings.
// Test frontend and Supabase SDK traffic are routed through the dedicated test Worker.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-test-api.kuro-sns-test.workers.dev/api",
  supabaseUrl: "https://kuro-sns-test-api.kuro-sns-test.workers.dev",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
