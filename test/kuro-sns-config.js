// KURO SNS test backend connection settings.
// Fill these values with the dedicated test Worker URL and your Supabase project.
// Never put a Supabase service-role key or Cloudinary API secret in this file.
window.KURO_SNS_CONFIG = Object.freeze({
  apiBase: "", // e.g. https://kuro-sns-test-api.<your-subdomain>.workers.dev/api
  supabaseUrl: "", // e.g. https://<project-ref>.supabase.co
  supabaseAnonKey: "" // publishable/anon key only
});
