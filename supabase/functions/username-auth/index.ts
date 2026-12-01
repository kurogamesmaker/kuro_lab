import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://www.kurolab.cc.cd",
  "https://admin.kurolab.cc.cd",
]);
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,24}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GENERIC_LOGIN_ERROR = "ユーザーネームまたはパスワードが正しくありません。";
const CLOUDFLARE_URL = "https://kurolab.cc.cd";

function cors(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
function norm(value: unknown) {
  return String(value || "").trim().toLowerCase();
}
function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, character => "\\" + character);
}
function validIdentity(value: string, action: string) {
  return USERNAME_PATTERN.test(value) || (action === "login" && value.length <= 254 && EMAIL_PATTERN.test(value));
}
async function callD1(operation: string, payload: Record<string, unknown>, origin: string | null, accessToken = "") {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (accessToken) headers.Authorization = "Bearer " + accessToken;
  const response = await fetch(CLOUDFLARE_URL + "/api/kuro-auth/" + operation, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => null);
  return { response, result };
}
async function consumeGate(action: string, identity: string, gateToken: string, origin: string | null) {
  return callD1("gate", {
    operation: "consume",
    authAction: action,
    identity,
    token: gateToken,
  }, origin);
}
async function issueCompatibilitySession(admin: any, anonClient: any, email: string) {
  const generated = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (generated.error) throw generated.error;
  const tokenHash = generated.data?.properties?.hashed_token || generated.data?.properties?.hashedToken;
  if (!tokenHash) throw new Error("compatibility_session_link_unavailable");
  // The link is generated internally and never sent to the email address.
  // verifyOtp exchanges the one-time hash for the existing Supabase-compatible session.
  const verified = await anonClient.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (verified.error || !verified.data?.session) throw verified.error || new Error("compatibility_session_unavailable");
  return { session: verified.data.session, user: verified.data.user };
}
async function findLegacyUser(admin: any, identity: string) {
  if (USERNAME_PATTERN.test(identity)) {
    const { data, error } = await admin.from("profiles")
      .select("id,username")
      .ilike("username", escapeLike(identity))
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) return null;
    const lookup = await admin.auth.admin.getUserById(data.id);
    if (lookup.error || !lookup.data?.user) return null;
    return { user: lookup.data.user, username: String(data.username || "") };
  }

  // Email lookup uses the Auth Admin API because public.profiles intentionally
  // does not expose a private email field.
  for (let page = 1; page <= 10; page++) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (listed.error) throw listed.error;
    const users = Array.isArray(listed.data?.users) ? listed.data.users : [];
    const user = users.find((candidate: any) => norm(candidate.email) === identity);
    if (user) {
      const profile = await admin.from("profiles").select("username").eq("id", user.id).maybeSingle();
      if (profile.error) throw profile.error;
      return { user, username: String(profile.data?.username || user.user_metadata?.username || "") };
    }
    if (users.length < 1000) break;
  }
  return null;
}
async function migrateLegacyCredential(
  user: any,
  username: string,
  identity: string,
  password: string,
  action: string,
  gateToken: string,
  accessToken: string,
  origin: string | null,
) {
  try {
    const migrated = await callD1("credentials", {
      operation: "migrate",
      authAction: action,
      identity,
      username,
      userId: user.id,
      password,
      gateToken,
    }, origin, accessToken);
    const success = migrated.response.ok && migrated.result?.success === true;
    const result = {
      success,
      status: migrated.response.status,
      code: String(migrated.result?.code || (success ? "ok" : "unknown")).slice(0, 80),
    };
    if (!success) console.warn("KURO D1 credential migration deferred", result);
    return result;
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.warn("KURO D1 credential migration request failed", { action, errorName });
    return { success: false, status: 0, code: "transport_error" };
  }
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply({ error: "認証サーバーの設定が不足しています。" }, 503, origin);

  const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
  const anonClient = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const identity = norm(body?.identity || body?.username);
    const password = String(body?.password || "");
    const gateToken = String(body?.gateToken || "");

    if (action === "change_username") {
      const username = String(body?.username || "").trim();
      if (!USERNAME_PATTERN.test(username)) return reply({ error: "ユーザーネームは半角英数字と_の3〜24文字で入力してください。" }, 400, origin);
      const bearer = req.headers.get("Authorization")?.replace(/^Bearer\\s+/i, "").trim() || "";
      if (!bearer) return reply({ error: "ログインしてください。" }, 401, origin);
      const { data: verified, error: verifyError } = await admin.auth.getUser(bearer);
      if (verifyError || !verified.user) return reply({ error: "ログイン状態を確認できません。再ログインしてください。" }, 401, origin);
      const previous = await admin.from("profiles").select("username").eq("id", verified.user.id).maybeSingle();
      if (previous.error) throw previous.error;
      const existing = await admin.from("profiles").select("id").ilike("username", escapeLike(username)).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data && existing.data.id !== verified.user.id) return reply({ error: "このユーザーネームは既に使用されています。" }, 409, origin);
      const updated = await admin.from("profiles").update({ username }).eq("id", verified.user.id).select("id,username").maybeSingle();
      if (updated.error) return reply({ error: /unique|duplicate/i.test(updated.error.message || "") ? "このユーザーネームは既に使用されています。" : "プロフィールを更新できませんでした。" }, 409, origin);
      const d1Rename = await callD1("credentials", { operation: "rename", username }, origin, bearer);
      if (!d1Rename.response.ok || d1Rename.result?.success !== true) {
        if (previous.data?.username) await admin.from("profiles").update({ username: previous.data.username }).eq("id", verified.user.id);
        return reply({ error: d1Rename.result?.error || "ユーザーネームを更新できませんでした。再度お試しください。" }, d1Rename.response.status || 503, origin);
      }
      const metaUpdate = await admin.auth.admin.updateUserById(verified.user.id, { user_metadata: { ...(verified.user.user_metadata || {}), username } });
      if (metaUpdate.error) console.warn("username metadata sync warning", metaUpdate.error.message);
      return reply({ success: true, username: updated.data?.username || username }, 200, origin);
    }

    if (action !== "register" && action !== "login") return reply({ error: "不正なリクエストです。" }, 400, origin);
    if (!validIdentity(identity, action)) {
      return reply({ error: action === "register" ? "ユーザーネームは半角英数字と_の3〜24文字で入力してください。" : GENERIC_LOGIN_ERROR }, 400, origin);
    }
    if (password.length < 8 || password.length > 72 || new TextEncoder().encode(password).byteLength > 256) {
      return reply({ error: action === "register" ? "パスワードは8〜72文字で入力してください。" : GENERIC_LOGIN_ERROR }, 400, origin);
    }
    if (!/^[a-f0-9]{64}$/i.test(gateToken)) return reply({ error: "認証情報がありません。再読み込みしてもう一度お試しください。" }, 403, origin);

    const gate = await consumeGate(action, identity, gateToken, origin);
    if (!gate.response.ok || gate.result?.success !== true) {
      return reply({ error: gate.result?.message || "認証情報の有効期限が切れました。もう一度お試しください。" }, gate.response.status === 429 ? 429 : gate.response.status >= 500 ? 503 : 403, origin);
    }

    if (action === "register") {
      const username = identity;
      const duplicate = await admin.from("profiles").select("id").ilike("username", escapeLike(username)).maybeSingle();
      if (duplicate.error) throw duplicate.error;
      if (duplicate.data) return reply({ error: "このユーザーネームは既に使用されています。" }, 409, origin);

      const authEmail = username.toLowerCase() + "@username.kurolab.invalid";
      const created = await admin.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          handle: username,
          kuro_username_login: true,
          kuro_password_configured: true,
        },
      });
      if (created.error || !created.data?.user) {
        const detail = String(created.error?.message || "");
        if (/already|registered|duplicate|unique|database error saving new user/i.test(detail)) {
          return reply({ error: "このユーザーネームは既に使用されているか、登録できない状態です。" }, 409, origin);
        }
        return reply({ error: "アカウントを作成できませんでした。入力内容を確認してください。" }, 400, origin);
      }
      const user = created.data.user;
      try {
        const profile = await admin.from("profiles").select("id,username").eq("id", user.id).maybeSingle();
        if (profile.error || !profile.data || norm(profile.data.username) !== username.toLowerCase()) {
          throw new Error("共通プロフィールを作成できませんでした。");
        }
        const legacy = await anonClient.auth.signInWithPassword({ email: authEmail, password });
        if (legacy.error || !legacy.data?.session) throw legacy.error || new Error("セッションを作成できませんでした。");
        const migration = await migrateLegacyCredential(user, username, identity, password, action, gateToken, legacy.data.session.access_token, origin);
        if (!migration.success) throw new Error("Cloudflareへの認証情報移行に失敗しました。再度お試しください。");
        return reply({ session: legacy.data.session, user: legacy.data.user }, 200, origin);
      } catch (error) {
        try { await admin.auth.admin.deleteUser(user.id); } catch (_) {}
        throw error;
      }
    }

    // All migrated accounts are verified only against Cloudflare D1.
    const d1 = await callD1("credentials", { operation: "verify", identity, password, gateToken }, origin);
    if (d1.response.ok && d1.result?.success === true && d1.result?.userId) {
      const found = await admin.auth.admin.getUserById(String(d1.result.userId));
      if (found.error || !found.data?.user?.email) return reply({ error: GENERIC_LOGIN_ERROR }, 401, origin);
      const generated = await admin.auth.admin.generateLink({ type: "magiclink", email: found.data.user.email });
      if (generated.error) throw generated.error;
      const tokenHash = generated.data?.properties?.hashed_token || generated.data?.properties?.hashedToken;
      if (!tokenHash) throw new Error("互換セッションを作成できませんでした。");
      const issued = await anonClient.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
      if (issued.error || !issued.data?.session) throw issued.error || new Error("互換セッションを作成できませんでした。");
      return reply({ session: issued.data.session, user: issued.data.user, source: "cloudflare-d1" }, 200, origin);
    }

    if (d1.response.status !== 409 || d1.result?.code !== "migration_required") {
      return reply({ error: d1.result?.error || GENERIC_LOGIN_ERROR }, d1.response.status === 503 ? 503 : 401, origin);
    }

    // Existing accounts are migrated on their first successful legacy-password login.
    const legacyUser = await findLegacyUser(admin, identity);
    if (!legacyUser?.user?.email || !legacyUser.username) return reply({ error: GENERIC_LOGIN_ERROR }, 401, origin);
    const legacy = await anonClient.auth.signInWithPassword({ email: legacyUser.user.email, password });
    if (legacy.error || !legacy.data?.session) return reply({ error: GENERIC_LOGIN_ERROR }, 401, origin);
    const migration = await migrateLegacyCredential(
      legacyUser.user, legacyUser.username, identity, password, action, gateToken,
      legacy.data.session.access_token, origin
    );
    if (!migration.success) {
      // Supabase has already verified the supplied password and issued a real
      // session. Do not lock a valid account out only because the optional
      // one-time D1 credential migration is unavailable.
      console.warn("KURO login accepted with Supabase session; D1 migration remains pending", {
        status: migration.status,
        code: migration.code,
      });
    }
    return reply({
      session: legacy.data.session,
      user: legacy.data.user,
      source: migration.success ? "migrated-to-cloudflare-d1" : "supabase-legacy-fallback",
      migrationPending: !migration.success,
    }, 200, origin);
  } catch (error) {
    console.error("username-auth error", error);
    return reply({ error: "認証処理でエラーが発生しました。時間をおいて再度お試しください。" }, 500, origin);
  }
});
