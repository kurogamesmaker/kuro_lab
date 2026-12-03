// KURO SNS test backend connection settings.
// Uses the public workers.dev endpoint; no custom domain is required.
// Only the Supabase publishable key is exposed here. Never place service-role keys here.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://kuro-sns-test-api.kuro-sns-test.workers.dev/api",
  supabaseUrl: "https://cprvpphlfpmiegjiutjn.supabase.co",
  supabaseAnonKey: "sb_publishable_BYPUfB0lrh26jV8_6ZQnpQ_wfAKOVyn"
});
