// KURO SNS uses the primary API Worker custom domain directly.
// The API Worker serves the app API and proxies Supabase with CORS for kurolab.cc.cd.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "https://api.kurosns.cc.cd/api",
  supabaseUrl: "https://api.kurosns.cc.cd",
  supabaseAnonKey: "kuro-sns-cloudflare-proxy"
});
