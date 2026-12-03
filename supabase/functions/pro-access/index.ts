import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://www.kurolab.cc.cd",
  "https://admin.kurolab.cc.cd"
]);

function retiredResponse(origin: string | null, status = 410) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify({
    error: "KURO LabのPRO・プラン機能は廃止されました。すべてのアカウントで共通機能をご利用いただけます。",
    code: "plan_tiers_retired"
  }), { status, headers });
}

Deno.serve((req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return retiredResponse(origin, 204);
  if (req.method !== "POST") return retiredResponse(origin, 405);
  return retiredResponse(origin, 410);
});
