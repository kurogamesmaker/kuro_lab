// KURO SNS routes API and Supabase traffic through the long-running KURO Lab Worker.
// The existing /kurosns-api reverse proxy forwards to the separate KURO SNS API account.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: window.location.origin + "/kurosns-api/api",
  supabaseUrl: window.location.origin + "/kurosns-api",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
