import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set(["https://kurolab.cc.cd", "https://www.kurolab.cc.cd"]);

function cors(origin: string | null) {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403, origin);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !service) return reply({ error: "メール変更サーバーの設定が不足しています。" }, 503, origin);
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
  if (!token) return reply({ error: "ログインしてください。" }, 401, origin);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return reply({ error: "有効なメールアドレスを入力してください。" }, 400, origin);
    }
    const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: verified, error: verifyError } = await admin.auth.getUser(token);
    const user = verified?.user;
    if (verifyError || !user || user.is_anonymous || user.app_metadata?.provider === "anonymous") {
      return reply({ error: "ログイン状態を確認できません。再ログインしてください。" }, 401, origin);
    }
    if (email === String(user.email || "").toLowerCase()) {
      return reply({ error: "現在と同じメールアドレスです。" }, 400, origin);
    }
    const { data: updated, error } = await admin.auth.admin.updateUserById(user.id, { email, email_confirm: true });
    if (error) {
      const message = /already|registered|duplicate/i.test(error.message || "")
        ? "このメールアドレスは既に使用されています。"
        : "メールアドレスを変更できませんでした。";
      return reply({ error: message }, 409, origin);
    }
    return reply({ success: true, email: updated.user?.email || email }, 200, origin);
  } catch (error) {
    console.error("change-email error", error);
    return reply({ error: "メールアドレスを変更できませんでした。時間をおいて再度お試しください。" }, 500, origin);
  }
});
